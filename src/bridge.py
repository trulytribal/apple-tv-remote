"""Private JSON-lines bridge for local Apple TV discovery and control."""
import asyncio
import copy
import json
import logging
import sys
import pyatv
from pyatv.const import Protocol, PairingRequirement, FeatureName, FeatureState, PowerState
from pyatv.exceptions import AuthenticationError, InvalidCredentialsError, PairingError
from pyatv.protocols import PROTOCOLS
from zeroconf.asyncio import AsyncServiceBrowser, AsyncZeroconf

logging.disable(logging.CRITICAL)
COMMANDS = {'up': 'Up', 'down': 'Down', 'left': 'Left', 'right': 'Right', 'select': 'Select', 'menu': 'Menu', 'home': 'Home', 'play_pause': 'PlayPause', 'volume_up': 'VolumeUp', 'volume_down': 'VolumeDown', 'power': 'TurnOn'}
PAIR_PROTOCOLS = (Protocol.Companion, Protocol.MRP, Protocol.AirPlay)

def emit(obj):
    print(json.dumps(obj), flush=True)

def is_apple_tv(config):
    # Exclude speakers, computers, and generic AirPlay receivers.
    info = config.device_info
    return info.operating_system.name in ('TvOS', 'Legacy') or 'AppleTV' in (info.raw_model or '')

async def scan_shared_port(loop):
    """Listen on the standard mDNS port. Linux firewalls drop replies to pyatv's own random port."""
    types = sorted({service + '.' for methods in PROTOCOLS.values() for service in methods.scan()} | {'_sleep-proxy._udp.local.'})
    async with AsyncZeroconf() as zeroconf:
        browser = AsyncServiceBrowser(zeroconf.zeroconf, types, handlers=[lambda **_: None])
        try:
            for _ in range(2):
                await asyncio.sleep(4)
                configs = await pyatv.scan(loop, timeout=3, aiozc=zeroconf)
                if any(map(is_apple_tv, configs)):
                    break
            return configs
        finally:
            await browser.async_cancel()

async def scan_network(loop):
    if sys.platform == 'linux':
        return await scan_shared_port(loop)
    return await pyatv.scan(loop, timeout=5)

class Bridge:
    def __init__(self, export_credentials=False):
        self.devices = {}
        self.credentials = {}
        self.export_credentials = export_credentials
        self.atv = None
        self.pairing = None
        self.pair_device = None
        self.connected_id = None
        self.last_power = PowerState.Unknown

    def connection_closed(self):
        self.atv = None
        self.connected_id = None
        emit({'event': 'disconnected', 'message': 'Apple TV disconnected. Select Connect to reconnect.'})

    def connection_lost(self, exception):
        self.connection_closed()

    def capabilities(self):
        return {cmd: self.atv.features.get_feature(getattr(FeatureName, feature)).state.name for cmd, feature in COMMANDS.items()}

    def power(self):
        # Some tvOS versions never report their power state, so fall back to the last thing we asked for.
        state = self.atv.power.power_state
        return self.last_power if state == PowerState.Unknown else state

    def powerstate_update(self, old_state, new_state):
        emit({'event': 'power', 'power': new_state.name})

    async def toggle_power(self):
        turn_on = self.power() != PowerState.On
        await (self.atv.power.turn_on() if turn_on else self.atv.power.turn_off())
        self.last_power = PowerState.On if turn_on else PowerState.Off
        return self.last_power.name

    async def disconnect(self):
        atv, self.atv = self.atv, None
        self.connected_id = None
        if atv:
            atv.listener = None
            await asyncio.gather(*atv.close(), return_exceptions=True)

    async def cancel_pair(self):
        pairing, self.pairing = self.pairing, None
        self.pair_device = None
        if pairing:
            try:
                await asyncio.wait_for(pairing.close(), timeout=2)
            except Exception:
                # Closing a completed or already dropped pairing socket cannot undo authentication.
                pass

    def device(self, ident):
        if ident not in self.devices:
            raise ValueError('device')
        config = copy.deepcopy(self.devices[ident])
        for service in config.services:
            cred = self.credentials.get(self.credential_key(ident, service))
            if cred:
                config.set_credentials(service.protocol, cred)
        return config

    @staticmethod
    def credential_key(ident, service):
        # A different service can take over as the device's main ID between scans.
        return (service.identifier or ident, service.protocol)

    @staticmethod
    def device_id(config):
        companion = config.get_service(Protocol.Companion)
        return (companion and companion.identifier) or config.identifier or str(config.address)

    def pairing_protocol(self, config, include_saved=False):
        for protocol in PAIR_PROTOCOLS:
            service = config.get_service(protocol)
            if (service and service.enabled and (include_saved or not service.credentials)
                    and service.pairing in (PairingRequirement.Optional, PairingRequirement.Mandatory)):
                return protocol.name
        return None

    async def connect(self, ident):
        await self.disconnect()
        config = self.device(ident)
        protocol = self.pairing_protocol(config)
        for service in config.services:
            if service.pairing == PairingRequirement.Mandatory and not service.credentials:
                service.enabled = False
        if any(service.enabled for service in config.services):
            try:
                self.atv = await asyncio.wait_for(
                    pyatv.connect(config, asyncio.get_running_loop()), timeout=7)
            except (AuthenticationError, InvalidCredentialsError):
                protocol = self.pairing_protocol(self.device(ident), include_saved=True)
            else:
                caps = self.capabilities()
                if any(caps[c] == 'Available' for c in ('up', 'select', 'menu')):
                    self.connected_id = ident
                    self.atv.listener = self
                    self.last_power = PowerState.Unknown
                    power = 'Unknown'
                    if caps['power'] == 'Available':
                        self.atv.power.listener = self
                        power = self.power().name
                    return {'connected': True, 'device': ident, 'capabilities': caps, 'power': power}
                await self.disconnect()
        return {'connected': False, 'needsPairing': bool(protocol), 'protocol': protocol}

    async def handle(self, req):
        action = req.get('action')
        loop = asyncio.get_running_loop()
        if action == 'restore_credentials' and self.export_credentials:
            for entry in req['credentials']:
                protocol = Protocol[entry['protocol']]
                if protocol in PAIR_PROTOCOLS and entry['credential']:
                    self.credentials[(entry['device'], protocol)] = entry['credential']
            return {}
        if action == 'scan':
            hosts = req.get('host')
            if hosts:
                import ipaddress
                ipaddress.IPv4Address(hosts)
            configs = await (pyatv.scan(loop, timeout=5, hosts=[hosts]) if hosts else scan_network(loop))
            configs = list(filter(is_apple_tv, configs))
            found = {self.device_id(c): c for c in configs}
            if not hosts and not self.connected_id:
                self.devices.clear()
            self.devices.update(found)
            return {'devices': [{'id': ident, 'name': c.name, 'address': str(c.address), 'model': c.device_info.model_str,
                'services': [{'protocol': s.protocol.name, 'pairing': s.pairing.name, 'enabled': s.enabled, 'paired': bool(self.credentials.get(self.credential_key(ident, s)) or s.credentials)} for s in c.services if s.protocol in (Protocol.Companion, Protocol.MRP, Protocol.AirPlay, Protocol.DMAP)]} for ident, c in found.items()]}
        if action == 'disconnect':
            await self.disconnect()
            return {'connected': False}
        if action == 'cancel_pair':
            await self.cancel_pair()
            return {'cancelled': True}
        if action == 'pair':
            await self.cancel_pair()
            ident = req['device']
            config = self.device(ident)
            protocol = Protocol[req['protocol']]
            service = config.get_service(protocol)
            if (not service or not service.enabled or protocol not in PAIR_PROTOCOLS
                    or service.pairing not in (PairingRequirement.Optional, PairingRequirement.Mandatory)):
                raise ValueError('protocol')
            self.pairing = await pyatv.pair(config, protocol, loop, name='Apple TV Remote')
            self.pair_device = ident
            try:
                await self.pairing.begin()
                if not self.pairing.device_provides_pin:
                    raise NotImplementedError('device PIN')
            except (Exception, asyncio.CancelledError):
                await self.cancel_pair()
                raise
            return {'pairing': True, 'protocol': protocol.name}
        if action == 'pin':
            if not self.pairing:
                raise ValueError('no pairing')
            pin = str(req.get('pin', ''))
            if len(pin) != 4 or not pin.isascii() or not pin.isdecimal():
                raise ValueError('PIN')
            pairing, ident = self.pairing, self.pair_device
            try:
                pairing.pin(int(pin))
                await asyncio.wait_for(pairing.finish(), timeout=12)
                if not pairing.has_paired or not pairing.service.credentials:
                    raise PairingError('not paired')
                protocol = pairing.service.protocol
                credential = pairing.service.credentials
                key = self.credential_key(ident, pairing.service)
                self.credentials[key] = credential
                if self.export_credentials:
                    emit({'event': 'credential', 'device': key[0], 'protocol': protocol.name,
                          'credential': credential})
            finally:
                await self.cancel_pair()
            result = {'paired': True, 'pairedProtocol': protocol.name}
            for delay in (0, 0.4, 1):
                if delay:
                    await asyncio.sleep(delay)
                try:
                    connection = await self.connect(ident)
                except (OSError, TimeoutError):
                    continue
                except Exception:
                    break
                if connection['connected']:
                    return {**result, **connection}
            return {**result, 'connected': False}
        if action == 'connect':
            await self.cancel_pair()
            return await self.connect(req['device'])
        if action == 'command':
            command = req.get('command')
            if command not in COMMANDS:
                raise ValueError('command')
            if not self.atv:
                raise ConnectionError('disconnected')
            state = self.atv.features.get_feature(getattr(FeatureName, COMMANDS[command])).state
            allowed = (FeatureState.Available,) if command.startswith('volume_') else (FeatureState.Available, FeatureState.Unknown)
            if state not in allowed:
                raise NotImplementedError('unavailable')
            if command == 'power':
                return {'sent': command, 'capabilities': self.capabilities(), 'power': await self.toggle_power()}
            # The audio interface waits for a level event that HDMI/IR outputs may never emit.
            # RemoteControl sends an actual volume key down/up through the paired protocol.
            target = self.atv.remote_control
            await getattr(target, command)()
            return {'sent': command, 'capabilities': self.capabilities()}
        raise ValueError('action')

ERRORS = {'AuthenticationError': 'Authentication failed. Pair this Apple TV again.', 'PairingError': 'Pairing failed. Start pairing again and enter the new PIN shown on the TV.', 'InvalidCredentialsError': 'Credentials were rejected. Pair again.', 'ConnectionRefusedError': 'Apple TV refused the connection. Wake it with its remote, then retry.', 'TimeoutError': 'Apple TV did not respond. Check that your Mac and TV are on the same network, then retry.', 'NotImplementedError': 'This feature or pairing method is not supported by this device. Try Companion or AirPlay pairing.', 'ValueError': 'Invalid selection or PIN. Rescan, select the TV, and enter its four-digit PIN.', 'ConnectionError': 'Disconnected. Connect to the Apple TV again.'}

async def main():
    bridge = Bridge(export_credentials='--remember-pairing' in sys.argv[1:])
    emit({'event': 'ready'})
    try:
        while line := await asyncio.to_thread(sys.stdin.readline):
            req = {}
            try:
                req = json.loads(line)
                result = await asyncio.wait_for(bridge.handle(req), timeout=40)
                emit({'id': req.get('id'), 'ok': True, 'result': result})
            except Exception as exc:
                kind = type(exc).__name__
                emit({'id': req.get('id'), 'ok': False, 'error': ERRORS.get(kind, 'Apple TV request failed (' + kind + '). Check the network or pair again.')})
    finally:
        await bridge.cancel_pair()
        await bridge.disconnect()

if __name__ == '__main__':
    asyncio.run(main())

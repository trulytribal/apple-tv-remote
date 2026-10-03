"""Private JSON-lines bridge. Credentials stay in process memory only."""
import asyncio
import copy
import json
import logging
import sys
import pyatv
from pyatv.const import Protocol, PairingRequirement, FeatureName, FeatureState

logging.disable(logging.CRITICAL)
COMMANDS = {'up': 'Up', 'down': 'Down', 'left': 'Left', 'right': 'Right', 'select': 'Select', 'menu': 'Menu', 'home': 'Home', 'play_pause': 'PlayPause', 'volume_up': 'VolumeUp', 'volume_down': 'VolumeDown'}

def emit(obj):
    print(json.dumps(obj), flush=True)

class Bridge:
    def __init__(self):
        self.devices = {}
        self.credentials = {}
        self.atv = None
        self.pairing = None
        self.pair_device = None
        self.connected_id = None

    def connection_closed(self):
        self.atv = None
        self.connected_id = None
        emit({'event': 'disconnected', 'message': 'Apple TV disconnected. Select Connect to reconnect.'})

    def connection_lost(self, exception):
        self.connection_closed()

    def capabilities(self):
        return {cmd: self.atv.features.get_feature(getattr(FeatureName, feature)).state.name for cmd, feature in COMMANDS.items()}

    async def disconnect(self):
        atv, self.atv = self.atv, None
        self.connected_id = None
        if atv:
            atv.listener = None
            await asyncio.gather(*atv.close(), return_exceptions=True)

    async def cancel_pair(self):
        if self.pairing:
            await self.pairing.close()
        self.pairing = None
        self.pair_device = None

    def device(self, ident):
        if ident not in self.devices:
            raise ValueError('device')
        config = copy.deepcopy(self.devices[ident])
        for service in config.services:
            cred = self.credentials.get((ident, service.protocol))
            if cred:
                config.set_credentials(service.protocol, cred)
        return config

    async def handle(self, req):
        action = req.get('action')
        loop = asyncio.get_running_loop()
        if action == 'scan':
            hosts = req.get('host')
            if hosts:
                import ipaddress
                ipaddress.IPv4Address(hosts)
            configs = await pyatv.scan(loop, timeout=5, hosts=[hosts] if hosts else None)
            # Exclude speakers, computers, and generic AirPlay receivers.
            configs = [c for c in configs if c.device_info.operating_system.name in ('TvOS', 'Legacy') or 'AppleTV' in (c.device_info.raw_model or '')]
            self.devices = {c.identifier or str(c.address): c for c in configs}
            return {'devices': [{'id': ident, 'name': c.name, 'address': str(c.address), 'model': c.device_info.model_str,
                'services': [{'protocol': s.protocol.name, 'pairing': s.pairing.name, 'enabled': s.enabled, 'paired': bool(self.credentials.get((ident, s.protocol)) or s.credentials)} for s in c.services if s.protocol in (Protocol.Companion, Protocol.MRP, Protocol.AirPlay, Protocol.DMAP)]} for ident, c in self.devices.items()]}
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
            if not service or service.pairing not in (PairingRequirement.Optional, PairingRequirement.Mandatory):
                raise ValueError('protocol')
            if protocol == Protocol.DMAP:
                raise NotImplementedError('legacy pairing')
            self.pairing = await pyatv.pair(config, protocol, loop)
            self.pair_device = ident
            await self.pairing.begin()
            if not self.pairing.device_provides_pin:
                await self.cancel_pair()
                raise NotImplementedError('device PIN')
            return {'pairing': True, 'protocol': protocol.name}
        if action == 'pin':
            if not self.pairing:
                raise ValueError('no pairing')
            pin = str(req.get('pin', ''))
            if len(pin) != 4 or not pin.isdigit():
                raise ValueError('PIN')
            pairing = self.pairing
            try:
                pairing.pin(int(pin))
                await pairing.finish()
                if not pairing.has_paired or not pairing.service.credentials:
                    raise RuntimeError('not paired')
                self.credentials[(self.pair_device, pairing.service.protocol)] = pairing.service.credentials
                return {'paired': True, 'protocol': pairing.service.protocol.name}
            finally:
                await self.cancel_pair()
        if action == 'connect':
            await self.cancel_pair()
            await self.disconnect()
            ident = req['device']
            config = self.device(ident)
            for s in config.services:
                if s.pairing == PairingRequirement.Mandatory and not s.credentials:
                    s.enabled = False
            if not any(s.enabled for s in config.services):
                return {'connected': False, 'needsPairing': True}
            self.atv = await pyatv.connect(config, loop)
            self.atv.listener = self
            caps = self.capabilities()
            if not any(caps[c] == 'Available' for c in ('up', 'select', 'menu')):
                await self.disconnect()
                return {'connected': False, 'needsPairing': True}
            self.connected_id = ident
            return {'connected': True, 'device': ident, 'capabilities': caps}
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
            # The audio interface waits for a level event that HDMI/IR outputs may never emit.
            # RemoteControl sends an actual volume key down/up through the paired protocol.
            target = self.atv.remote_control
            await getattr(target, command)()
            return {'sent': command, 'capabilities': self.capabilities()}
        raise ValueError('action')

ERRORS = {'AuthenticationError': 'Authentication failed. Pair this Apple TV again.', 'PairingError': 'Pairing failed. Start pairing again and enter the new PIN shown on the TV.', 'InvalidCredentialsError': 'Credentials were rejected. Pair again.', 'ConnectionRefusedError': 'Apple TV refused the connection. Wake it with its remote, then retry.', 'TimeoutError': 'Apple TV did not respond. Check that your Mac and TV are on the same network, then retry.', 'NotImplementedError': 'This feature or pairing method is not supported by this device. Try Companion or AirPlay pairing.', 'ValueError': 'Invalid selection or PIN. Rescan, select the TV, and enter its four-digit PIN.', 'ConnectionError': 'Disconnected. Connect to the Apple TV again.'}

async def main():
    bridge = Bridge()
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

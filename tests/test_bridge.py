import unittest
from ipaddress import IPv4Address
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch
from bridge import Bridge, COMMANDS, scan_network
from pyatv.const import Protocol, PairingRequirement, FeatureState, PowerState
from pyatv.conf import AppleTV, ManualService
from pyatv.exceptions import PairingError

class BridgeTests(unittest.IsolatedAsyncioTestCase):
    async def test_commands_require_connection_and_allowlist(self):
        b = Bridge()
        with self.assertRaises(ConnectionError):
            await b.handle({'action': 'command', 'command': 'up'})
        with self.assertRaises(ValueError):
            await b.handle({'action': 'command', 'command': 'turn_off'})

    async def test_volume_is_gated_and_navigation_routes(self):
        b = Bridge()
        up, volume = AsyncMock(), AsyncMock()
        b.atv = SimpleNamespace(features=SimpleNamespace(get_feature=lambda f: SimpleNamespace(state=FeatureState.Unknown)), remote_control=SimpleNamespace(up=up,volume_up=volume), audio=SimpleNamespace(volume_up=AsyncMock()))
        await b.handle({'action': 'command', 'command': 'up'})
        up.assert_awaited_once()
        with self.assertRaises(NotImplementedError):
            await b.handle({'action': 'command', 'command': 'volume_up'})
        volume.assert_not_awaited()

    async def test_power_switches_to_the_other_state(self):
        for state, expected in ((PowerState.Off, ['on', 'off']), (PowerState.On, ['off', 'on']), (PowerState.Unknown, ['on', 'off'])):
            sent = []
            async def turn_on(): sent.append('on')
            async def turn_off(): sent.append('off')
            b = Bridge()
            b.atv = SimpleNamespace(features=SimpleNamespace(get_feature=lambda f: SimpleNamespace(state=FeatureState.Available)), power=SimpleNamespace(power_state=state, turn_on=turn_on, turn_off=turn_off))
            for _ in expected:
                result = await b.handle({'action': 'command', 'command': 'power'})
            self.assertEqual(sent, expected, state)
            self.assertEqual(result['power'], 'On' if expected[-1] == 'on' else 'Off')
            with patch('bridge.emit') as emit:
                b.powerstate_update(None, state)
            emit.assert_called_once_with({'event': 'power', 'power': state.name})
            self.assertEqual(b.power(), state)

    async def test_volume_uses_remote_key_not_notification_wait(self):
        b=Bridge()
        key,audio=AsyncMock(),AsyncMock()
        b.atv=SimpleNamespace(features=SimpleNamespace(get_feature=lambda f:SimpleNamespace(state=FeatureState.Available)),remote_control=SimpleNamespace(volume_down=key),audio=SimpleNamespace(volume_down=audio))
        result=await b.handle({'action':'command','command':'volume_down'})
        key.assert_awaited_once()
        audio.assert_not_awaited()
        self.assertEqual(result['sent'],'volume_down')

    async def test_command_failure_keeps_connection_but_listener_loss_clears_it(self):
        b=Bridge()
        atv=SimpleNamespace(features=SimpleNamespace(get_feature=lambda f:SimpleNamespace(state=FeatureState.Available)),remote_control=SimpleNamespace(volume_down=AsyncMock(side_effect=TimeoutError())))
        b.atv=atv
        with self.assertRaises(TimeoutError):
            await b.handle({'action':'command','command':'volume_down'})
        self.assertIs(b.atv,atv)
        with patch('bridge.emit') as emit:
            b.connection_lost(ConnectionError())
        self.assertIsNone(b.atv)
        self.assertEqual(emit.call_args.args[0]['event'],'disconnected')

    async def test_accepted_pin_survives_cleanup_error_and_first_connection_failure(self):
        b = Bridge(export_credentials=True)
        p = SimpleNamespace(pin=Mock(), finish=AsyncMock(), close=AsyncMock(side_effect=OSError()), has_paired=True, service=SimpleNamespace(identifier='tv', protocol=Protocol.Companion, credentials='test-secret'))
        b.pairing, b.pair_device = p, 'tv'
        connection = {'connected': True, 'device': 'tv'}
        with patch.object(b, 'connect', AsyncMock(side_effect=[ConnectionRefusedError(), connection])) as connect, patch('bridge.emit') as emit:
            result = await b.handle({'action': 'pin', 'pin':'0123'})
        self.assertEqual(result, {'paired': True, 'pairedProtocol': 'Companion', **connection})
        self.assertNotIn('test-secret', str(result))
        self.assertEqual(b.credentials[('tv', Protocol.Companion)], 'test-secret')
        self.assertEqual(emit.call_args.args[0]['credential'], 'test-secret')
        self.assertEqual(connect.await_count, 2)
        p.pin.assert_called_once_with(123)
        p.close.assert_awaited_once()
        self.assertIsNone(b.pairing)

    async def test_accepted_pin_remains_paired_if_connection_stays_offline(self):
        b = Bridge()
        p = SimpleNamespace(pin=Mock(), finish=AsyncMock(), close=AsyncMock(), has_paired=True, service=SimpleNamespace(identifier='tv', protocol=Protocol.Companion, credentials='test-secret'))
        b.pairing, b.pair_device = p, 'tv'
        with patch.object(b, 'connect', AsyncMock(side_effect=TimeoutError())) as connect:
            result = await b.handle({'action': 'pin', 'pin':'1234'})
        self.assertEqual(result, {'paired': True, 'pairedProtocol': 'Companion', 'connected': False})
        self.assertEqual(b.credentials[('tv', Protocol.Companion)], 'test-secret')
        self.assertEqual(connect.await_count, 3)

    async def test_relaunch_restores_credentials_before_connecting(self):
        b = Bridge(export_credentials=True)
        config = AppleTV(IPv4Address('192.0.2.2'), 'TV')
        config.add_service(ManualService('companion-id', Protocol.Companion, 1234, {},
                                         pairing_requirement=PairingRequirement.Mandatory))
        config.add_service(ManualService('airplay-id', Protocol.AirPlay, 1235, {},
                                         pairing_requirement=PairingRequirement.Mandatory))
        self.assertEqual(config.identifier, 'airplay-id')
        ident = b.device_id(config)
        self.assertEqual(ident, 'companion-id')
        b.devices[ident] = config
        atv = SimpleNamespace(power=SimpleNamespace(power_state=PowerState.Off), features=SimpleNamespace(get_feature=lambda f: SimpleNamespace(state=FeatureState.Available)))
        with patch('bridge.pyatv.connect', AsyncMock(return_value=atv)) as connect:
            first = await b.handle({'action': 'connect', 'device': ident})
            self.assertEqual(first, {'connected': False, 'needsPairing': True, 'protocol': 'Companion'})
            connect.assert_not_called()
            await b.handle({'action': 'restore_credentials', 'credentials': [
                {'device': 'companion-id', 'protocol': 'Companion', 'credential': 'saved-credential'}
            ]})
            result = await b.handle({'action': 'connect', 'device': ident})
        self.assertTrue(result['connected'])
        self.assertEqual(result['power'], 'Off')
        self.assertEqual(connect.call_args.args[0].get_service(Protocol.Companion).credentials,
                         'saved-credential')

    async def test_pair_failure_never_claims_success(self):
        b = Bridge()
        p = SimpleNamespace(pin=lambda n: None, finish=AsyncMock(), close=AsyncMock(), has_paired=False, service=SimpleNamespace(protocol=Protocol.Companion, credentials=None))
        b.pairing, b.pair_device = p, 'tv'
        with self.assertRaises(PairingError):
            await b.handle({'action':'pin', 'pin':'1234'})
        self.assertEqual(b.credentials, {})
        p.close.assert_awaited_once()

    async def test_scan_filters_speakers_and_never_returns_credentials(self):
        def config(ident, os):
            return SimpleNamespace(identifier=ident, address='192.168.1.2', name=ident, device_info=SimpleNamespace(operating_system=SimpleNamespace(name=os), raw_model='AppleTV14,1' if os=='TvOS' else 'Audio', model_str='TV'), get_service=lambda p:None, services=[SimpleNamespace(identifier=ident, protocol=Protocol.AirPlay, pairing=PairingRequirement.Mandatory, enabled=True, credentials='private')])
        b=Bridge()
        with patch('bridge.scan_network',AsyncMock(return_value=[config('tv','TvOS'),config('speaker','Unknown')])):
            result=await b.handle({'action':'scan'})
        self.assertEqual(len(result['devices']),1)
        self.assertNotIn('private',str(result))

    async def test_linux_scans_on_the_shared_port_until_a_tv_answers(self):
        tv=SimpleNamespace(device_info=SimpleNamespace(operating_system=SimpleNamespace(name='TvOS'), raw_model='AppleTV14,1'))
        scan=AsyncMock(side_effect=[[],[tv]])
        browser=Mock(return_value=SimpleNamespace(async_cancel=AsyncMock()))
        with patch('bridge.sys.platform','linux'), patch('bridge.asyncio.sleep',AsyncMock()), patch('bridge.AsyncZeroconf') as zeroconf, patch('bridge.AsyncServiceBrowser',browser), patch('bridge.pyatv.scan',scan):
            self.assertEqual(await scan_network(None),[tv])
        shared=zeroconf.return_value.__aenter__.return_value
        self.assertEqual([call.kwargs['aiozc'] for call in scan.await_args_list],[shared,shared])
        self.assertIn('_airplay._tcp.local.',browser.call_args.args[1])
        browser.return_value.async_cancel.assert_awaited_once()

if __name__ == '__main__': unittest.main()

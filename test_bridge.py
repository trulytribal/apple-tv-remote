import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from bridge import Bridge, COMMANDS
from pyatv.const import Protocol, PairingRequirement, FeatureState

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

    async def test_pair_success_keeps_secret_in_memory_and_closes(self):
        b = Bridge()
        p = SimpleNamespace(pin=lambda n: None, finish=AsyncMock(), close=AsyncMock(), has_paired=True, service=SimpleNamespace(protocol=Protocol.Companion, credentials='test-secret'))
        b.pairing, b.pair_device = p, 'tv'
        result = await b.handle({'action': 'pin', 'pin':'1234'})
        self.assertEqual(result, {'paired': True, 'protocol': 'Companion'})
        self.assertNotIn('test-secret', str(result))
        self.assertEqual(b.credentials[('tv', Protocol.Companion)], 'test-secret')
        p.close.assert_awaited_once()
        self.assertIsNone(b.pairing)

    async def test_pair_failure_never_claims_success(self):
        b = Bridge()
        p = SimpleNamespace(pin=lambda n: None, finish=AsyncMock(), close=AsyncMock(), has_paired=False, service=SimpleNamespace(protocol=Protocol.Companion, credentials=None))
        b.pairing, b.pair_device = p, 'tv'
        with self.assertRaises(RuntimeError):
            await b.handle({'action':'pin', 'pin':'1234'})
        self.assertEqual(b.credentials, {})
        p.close.assert_awaited_once()

    async def test_scan_filters_speakers_and_never_returns_credentials(self):
        def config(ident, os):
            return SimpleNamespace(identifier=ident, address='192.168.1.2', name=ident, device_info=SimpleNamespace(operating_system=SimpleNamespace(name=os), raw_model='AppleTV14,1' if os=='TvOS' else 'Audio', model_str='TV'), get_service=lambda p:None, services=[SimpleNamespace(protocol=Protocol.AirPlay, pairing=PairingRequirement.Mandatory, enabled=True, credentials='private')])
        b=Bridge()
        with patch('bridge.pyatv.scan',AsyncMock(return_value=[config('tv','TvOS'),config('speaker','Unknown')])):
            result=await b.handle({'action':'scan'})
        self.assertEqual(len(result['devices']),1)
        self.assertNotIn('private',str(result))

if __name__ == '__main__': unittest.main()

"""Mock-only client checks. No sockets, TV commands, or app startup."""
import contextlib
import importlib.util
import io
from pathlib import Path
import unittest
from unittest.mock import MagicMock, patch

spec = importlib.util.spec_from_file_location('raycast_client', Path(__file__).with_name('raycast-client.py'))
client = importlib.util.module_from_spec(spec)
spec.loader.exec_module(client)


class RaycastClientTests(unittest.TestCase):
    def invoke(self, replies=(), command='volume_up', connect_error=None, send_error=None, clock=None):
        connection = MagicMock()
        connection.__enter__.return_value = connection
        connection.recv.side_effect = replies
        connection.connect.side_effect = connect_error
        connection.sendall.side_effect = send_error
        output = io.StringIO()
        with patch.object(client.socket, 'socket', return_value=connection) as factory, patch.object(client.time, 'monotonic', side_effect=clock or [0] * 20), contextlib.redirect_stdout(output):
            result = client.main([command])
        return result, output.getvalue(), connection, factory

    def test_success_and_exact_local_path(self):
        result, output, connection, factory = self.invoke([b'{"ok":', b'true}\n'])
        self.assertEqual(result, 0)
        self.assertEqual(output, 'Apple TV volume up\n')
        factory.assert_called_once_with(client.socket.AF_UNIX, client.socket.SOCK_STREAM)
        connection.connect.assert_called_once_with(str(client.SOCKET_PATH))
        connection.sendall.assert_called_once_with(b'{"command": "volume_up"}\n')

    def test_total_deadline_does_not_reset_for_partial_responses(self):
        result, output, connection, _ = self.invoke([b'{', b'"ok":'], clock=[0, 0, 1, 20, 59, 61])
        self.assertEqual(result, 1)
        self.assertIn('may still execute', output)
        self.assertEqual([call.args[0] for call in connection.settimeout.call_args_list], [5.0, 59.0, 40.0, 1.0])
        connection.sendall.assert_called_once()
        self.assertEqual(connection.recv.call_count, 2)

    def test_lost_or_invalid_confirmation_never_retries(self):
        for replies in ([b''], [TimeoutError()], [ConnectionResetError()], [b'garbage\n'], [b'{}\n'], [b'x' * 4097]):
            with self.subTest(replies=replies):
                result, output, connection, _ = self.invoke(replies)
                self.assertEqual(result, 1)
                self.assertIn('No retry was sent', output)
                self.assertIn('Check the TV', output)
                connection.sendall.assert_called_once()

    def test_partial_send_failure_is_unknown(self):
        result, output, connection, _ = self.invoke(send_error=BrokenPipeError())
        self.assertEqual(result, 1)
        self.assertIn('already have executed', output)
        connection.sendall.assert_called_once()
        connection.recv.assert_not_called()

    def test_server_failure_is_reported(self):
        result, output, connection, _ = self.invoke([b'{"ok":false,"error":"Disconnected"}\n'])
        self.assertEqual(result, 1)
        self.assertEqual(output, 'Disconnected\n')
        connection.sendall.assert_called_once()

    def test_connection_failure_sends_nothing(self):
        for error in (FileNotFoundError(), ConnectionRefusedError(), TimeoutError()):
            with self.subTest(error=error):
                result, output, connection, _ = self.invoke(connect_error=error)
                self.assertEqual(result, 1)
                self.assertNotIn('may still execute', output)
                connection.sendall.assert_not_called()

    def test_invalid_command_never_opens_socket(self):
        result, output, _, factory = self.invoke(command='turn_off')
        self.assertEqual(result, 1)
        self.assertEqual(output, 'Invalid Apple TV command\n')
        factory.assert_not_called()


if __name__ == '__main__':
    unittest.main()

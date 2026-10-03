"""Send one allowlisted action to the running app's owner-only Unix socket."""
import json
from pathlib import Path
import socket
import sys
import time

ALLOWED = {'play_pause', 'menu', 'home', 'volume_up', 'volume_down'}
RESPONSE_TIMEOUT = 60.0
SOCKET_PATH = Path(__file__).resolve().parent / '.runtime' / 'remote.sock'
UNKNOWN_OUTCOME = (
    'No confirmation from Apple TV Remote. The command may still execute or may '
    'already have executed. No retry was sent. Check the TV before issuing it again.'
)


class OutcomeUnknown(RuntimeError):
    pass


def send_command(command):
    if command not in ALLOWED:
        raise ValueError('Invalid Apple TV command')
    deadline = time.monotonic() + RESPONSE_TIMEOUT

    def remaining():
        seconds = deadline - time.monotonic()
        if seconds <= 0:
            raise TimeoutError('Response deadline reached')
        return seconds

    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as connection:
        connection.settimeout(min(5.0, remaining()))
        connection.connect(str(SOCKET_PATH))
        # A send failure can follow a partial delivery. Never retry automatically.
        try:
            connection.settimeout(remaining())
            connection.sendall((json.dumps({'command': command}) + '\n').encode())
            response = b''
            while b'\n' not in response:
                connection.settimeout(remaining())
                data = connection.recv(1024)
                if not data:
                    raise RuntimeError('Remote closed without confirmation')
                response += data
                if len(response) > 4096:
                    raise RuntimeError('Invalid response')
            result = json.loads(response.split(b'\n')[0])
            if not isinstance(result, dict) or not isinstance(result.get('ok'), bool):
                raise RuntimeError('Invalid response')
        except (OSError, RuntimeError, ValueError) as error:
            raise OutcomeUnknown(UNKNOWN_OUTCOME) from error
        if not result['ok']:
            raise RuntimeError(result.get('error') or 'Command failed')


def main(argv=None):
    args = sys.argv[1:] if argv is None else argv
    if len(args) != 1 or args[0] not in ALLOWED:
        print('Invalid Apple TV command')
        return 1
    try:
        send_command(args[0])
    except (FileNotFoundError, ConnectionRefusedError):
        print('Open Apple TV Remote and connect to your TV first.')
        return 1
    except TimeoutError:
        print('Could not connect to Apple TV Remote within 5 seconds. No command was sent.')
        return 1
    except Exception as error:
        print(str(error))
        return 1
    print('Apple TV ' + args[0].replace('_', ' '))
    return 0


if __name__ == '__main__':
    sys.exit(main())

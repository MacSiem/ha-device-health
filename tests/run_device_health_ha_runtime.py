"""Run one isolated, native-architecture Home Assistant runtime container."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

SUPPORTED_HA_VERSIONS = {'2025.2.0', '2026.11.3', '2026.12.0b3'}


def temporary_parent() -> Path:
    """Use GitHub's ephemeral workspace in CI; locally TMPDIR or the system default."""
    if os.environ.get('GITHUB_ACTIONS') == 'true':
        runner_temp = os.environ.get('RUNNER_TEMP')
        if not runner_temp:
            raise RuntimeError('RUNNER_TEMP is required in GitHub Actions')
        parent = Path(runner_temp)
    else:
        parent = Path(tempfile.gettempdir())
    parent.mkdir(parents=True, exist_ok=True)
    return parent


def main(argv: list[str]) -> int:
    if len(argv) != 1 or argv[0] not in SUPPORTED_HA_VERSIONS:
        supported = ', '.join(sorted(SUPPORTED_HA_VERSIONS))
        raise SystemExit(f'usage: {Path(__file__).name} <HA version>; supported: {supported}')

    version = argv[0]
    image = f'ghcr.io/home-assistant/home-assistant:{version}'
    root = Path(__file__).resolve().parents[1]
    with tempfile.TemporaryDirectory(prefix='device-health-runtime-', dir=temporary_parent()) as temp:
        config = Path(temp)
        shutil.copy(root / 'tests/device_health_ha_runtime.py', config / 'scenario.py')
        # No --platform: Docker selects the native image architecture (including arm64 on macOS).
        command = [
            'docker', 'run', '--rm', '--network', 'none', '--cpus', '2',
            '--memory', '1g', '--memory-swap', '1g',
            # Keep HA's generated directories removable by the runner.
            '--user', f'{os.getuid()}:{os.getgid()}',
            '-v', f'{config}:/config',
            '-v', f'{root}/custom_components/ha_device_health:/source/integration:ro',
            '-v', f'{root}/tests/fixtures/device_health_fixture:/source/fixture:ro',
            '--entrypoint', 'python', image, '/config/scenario.py',
        ]
        print(f'Running verified native HA runtime pin: {image}', flush=True)
        return subprocess.run(command, check=False).returncode


raise SystemExit(main(sys.argv[1:]))

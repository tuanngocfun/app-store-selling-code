"""Deploy persistent SQLite to Railway production, on an existing service or in an empty project."""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
CLI = shutil.which('railway') or str(ROOT / '.local/railway-tools/node_modules/@railway/cli/bin/railway')
UUID = r'[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}'
REPO = 'tuanngocfun/app-store-selling-code'
SERVICE_NAMES = {'risen-gaming', 'app-store-selling-code'}


def target(value):
    value = value.strip()
    if re.fullmatch(UUID, value):
        return value, None
    url = urlsplit(value)
    match = re.fullmatch(
        rf'/project/({UUID})(?:/service/({UUID})(?:/(?:deployments|settings|variables|metrics|logs))?)?/?',
        url.path,
    )
    if url.scheme != 'https' or url.hostname not in {'railway.app', 'railway.com'} or not match:
        raise SystemExit('Paste the Railway project or service URL, including the project ID.')
    return match.groups()


def prepare(dest):
    # Stage an explicit list of Docker inputs only. No Git history, profiles or databases.
    paths = [
        'Dockerfile', '.dockerignore', 'railway.json', 'package.json', 'pnpm-workspace.yaml',
        'pnpm-lock.yaml', 'frontend/index.html', 'frontend/package.json', 'frontend/vite.config.js',
        'backend/package.json', 'backend/catalog.json', 'scripts/compress.mjs', 'scripts/responsive.mjs',
    ]
    for pattern in ('backend/*.js', 'frontend/src/**/*.jsx', 'frontend/src/**/*.css',
                    'frontend/src/**/*.png', 'frontend/public/media/*.webp'):
        paths.extend(str(item.relative_to(ROOT)) for item in ROOT.glob(pattern))
    for name in paths:
        source = ROOT / name
        if source.is_symlink() or not source.resolve().is_relative_to(ROOT) or not source.is_file():
            raise SystemExit('Missing or unexpected release input ' + name)
        file = dest / name
        file.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, file)
        file.chmod(0o644)
    # The parent temporary folder is private. Docker needs traversable subdirectories for USER node.
    for item in dest.rglob('*'):
        if item.is_dir():
            item.chmod(0o755)
    if len(list(dest.glob('frontend/public/media/*.webp'))) != 70:
        raise SystemExit('Review the local media folder before deploying.')


def require_rows(rows, *fields):
    if not isinstance(rows, list) or any(
        not isinstance(row, dict)
        or any(not isinstance(row.get(key), str) or not row[key] for key in fields)
        for row in rows
    ):
        raise SystemExit('Unexpected Railway response. Check the service in Railway before retrying.')


def select_service(services, service_id):
    require_rows(services, 'id', 'name')
    if not services and not service_id:
        return None
    candidates = [s for s in services if s['id'] == service_id] if service_id else services
    if len(candidates) != 1 or candidates[0]['name'] not in SERVICE_NAMES:
        raise SystemExit('Select the app-store-selling-code or risen-gaming service in production and copy its URL.')
    service = candidates[0]
    if 'source' not in service or (service['source'] is not None and not isinstance(service['source'], dict)):
        raise SystemExit('Cannot verify the source of this service. Review it in Railway before retrying.')
    source = service['source'] or {}
    if source.get('image') or source.get('repo') not in (None, REPO):
        raise SystemExit('That service has a different source. No changes made.')
    return service


def needs_volume(service):
    if service is None:
        return True
    if service.get('volumeMigrating'):
        raise SystemExit('Wait until the volume migration is complete.')
    mounts = service.get('volumes')
    require_rows(mounts, 'mountPath')
    if mounts == []:
        return True
    if len(mounts) != 1 or mounts[0]['mountPath'] != '/state':
        raise SystemExit('This service already has different storage. Review it before deploying.')
    state = str(mounts[0].get('state', '')).upper()
    if any(change in state for change in ('DELET', 'MIGRAT', 'PENDING', 'DETACH', 'CREATING')):
        raise SystemExit('Wait until the storage change is complete.')
    return False


def wait_for_build(run, service_id, deployment_id):
    previous = ''
    for _ in range(90):
        rows = run('deployment', 'list', '--service', service_id, '--limit', '5', capture=True)
        require_rows(rows, 'id', 'status')
        latest = next((row for row in rows if row['id'] == deployment_id), None)
        if latest:
            status = latest['status'].upper()
            if status != previous:
                print('Railway', status, flush=True)
                previous = status
            if status == 'SUCCESS':
                print('Deployment succeeded. To share it, use Settings → Networking → Generate Domain on port 5000.')
                return
            if status in {'FAILED', 'CRASHED', 'REMOVED', 'SKIPPED', 'CANCELED', 'CANCELLED'}:
                raise SystemExit('Open the new deployment in Railway to view its build and deploy logs.')
        time.sleep(8)
    raise SystemExit('Deployment status is still pending. Check Railway before retrying.')


def deploy(run, work, project, requested_id):
    print('This helper deploys persistent SQLite to production only. It ignores any URL environment selection.')
    run('login', '--browserless')
    link = ['link', '--project', project, '--environment', 'production']
    if requested_id:
        link.extend(['--service', requested_id])
    run(*link)
    service = select_service(run('service', 'list', capture=True), requested_id)
    create_volume = needs_volume(service)
    name = service['name'] if service else 'risen-gaming'
    print('Target', name, 'in production, project', project)
    print('Existing GitHub connections are preserved. No services or volumes will be removed.')
    if service:
        # CLI JSON and KV variable listings include raw secret values. Never request them here.
        print('In Railway, check the production service’s Variables tab for the name DATABASE_URL.')
        print('If present or unsure, stop here. DATABASE_URL selects PostgreSQL instead of SQLite.')
        print('Keep values private. This helper does not read or change DATABASE_URL.')
    else:
        print('A new service will be created.')
    if create_volume:
        print('A persistent volume will be attached at /state for SQLite.')
    print('Sets PORT=5000, ALLOW_EPHEMERAL=false and RAILWAY_RUN_UID=0 for volume setup.')
    print('The app drops privileges before serving. Existing variables with these three names are replaced.')
    print('This uploads the local Docker build. Running the service and storage can use Railway credits.')
    confirm = 'confirm DATABASE_URL is absent and deploy' if service else 'create the service and deploy'
    if input(f'Type deploy to {confirm}, or press Enter to stop > ').strip() != 'deploy':
        return
    if not service:
        run('add', '--service', name)
        service = select_service(run('service', 'list', capture=True), None)
        if not service or service['name'] != name:
            raise SystemExit('Wait for the new service to appear before retrying.')
        create_volume = needs_volume(service)
    sid = service['id']
    run('variable', 'set', 'RAILWAY_RUN_UID=0', 'PORT=5000', 'ALLOW_EPHEMERAL=false',
        '--service', sid, '--skip-deploys')
    if create_volume:
        run('volume', '--service', sid, 'add', '--mount-path', '/state')
    info = run('up', str(work), '--path-as-root', '--no-gitignore', '--service', sid,
               '--environment', 'production', '--detach', capture=True)
    if not isinstance(info, dict) or not isinstance(info.get('deploymentId'), str) or not info['deploymentId']:
        raise SystemExit('No deployment ID returned. Check the service in Railway before retrying.')
    print('Uploaded deployment', info['deploymentId'], flush=True)
    if info.get('logsUrl'):
        print(info['logsUrl'])
    wait_for_build(run, sid, info['deploymentId'])


def main():
    os.umask(0o077)
    (ROOT / '.local').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=ROOT / '.local', prefix='railway-run-') as tmp:
        home, work = Path(tmp)/'profile', Path(tmp)/'store'
        home.mkdir()
        work.mkdir()
        prepare(work)
        # Keep sign-in state outside the upload and remove it after the command.
        env = {
            'PATH': os.environ['PATH'], 'HOME': str(home), 'LANG': 'C.UTF-8',
            'TERM': os.getenv('TERM', 'xterm'), 'RAILWAY_NO_AUTO_UPDATE': '1',
        }
        def run(*args, capture=False):
            command = [CLI, *args]
            if capture:
                command.append('--json')
            p = subprocess.run(command, cwd=work, env=env, check=True, text=True,
                               stdout=subprocess.PIPE if capture else None)
            if capture:
                return json.loads(p.stdout)
        if sys.argv[1:] == ['--check']:
            run('--version')
            print('Offline check passed. No sign-in or deployment.')
            return
        if sys.argv[1:]:
            raise SystemExit('Run with no arguments to deploy or use --check for an offline check.')
        deploy(run, work, *target(input('Paste your Railway service or project URL > ')))


if __name__ == '__main__':
    try:
        main()
    except subprocess.CalledProcessError as error:
        sys.exit('Railway stopped during ' + error.cmd[1] + '. Check the preceding message. '
                 'Earlier changes may have applied. Inspect the service, variables and volume before retrying.')
    except FileNotFoundError as error:
        sys.exit('Missing file or Railway CLI. ' + str(error))
    except (EOFError, KeyboardInterrupt):
        sys.exit('Deployment interrupted. Check Railway before retrying.')
    except (ValueError, KeyError) as error:
        sys.exit('Unexpected CLI response. Check the deployment in Railway before retrying. ' + str(error))

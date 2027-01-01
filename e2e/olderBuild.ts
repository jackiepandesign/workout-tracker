import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const ROOT = join(import.meta.dirname, '..')

/** Builds the app as it was at a commit, in a temporary folder and with the packages installed here. */
export async function buildCommit(commit: string) {
  const folder = await mkdtemp(join(tmpdir(), 'workout-tracker-'))
  const remove = () => rm(folder, { recursive: true, force: true })
  try {
    const archive = join(folder, 'source.tar')
    await run('git', ['archive', '--output', archive, commit], { cwd: ROOT }).catch((cause) => {
      throw new Error(`Commit ${commit} is missing. Get the whole history with "git fetch --unshallow".`, { cause })
    })
    const source = join(folder, 'source')
    await mkdir(source)
    await run('tar', ['-xf', archive, '-C', source])
    await symlink(join(ROOT, 'node_modules'), join(source, 'node_modules'), 'junction')
    await run(process.execPath, ['node_modules/vite/bin/vite.js', 'build'], { cwd: source })
    return { dist: join(source, 'dist'), remove }
  } catch (e) {
    await remove()
    throw e
  }
}

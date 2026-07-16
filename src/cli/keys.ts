import { pool } from '../db.ts'
import { hashKey, newKey } from '../keys.ts'

const [cmd, ...args] = process.argv.slice(2)

const usage = `usage:
  npm run keys -- add <project> [name]
  npm run keys -- list
  npm run keys -- disable <id>`

switch (cmd) {
  case 'add': {
    const [project, name = project] = args
    if (!project) {
      console.error(usage)
      process.exitCode = 1
      break
    }
    const key = newKey()
    const { rows } = await pool.query(
      'insert into api_keys (name, project, key_hash) values ($1, $2, $3) returning id',
      [name, project, hashKey(key)],
    )
    console.log(`key #${rows[0].id} for ${project}:\n\n  ${key}\n\nsave it, it's not stored anywhere`)
    break
  }
  case 'list': {
    const { rows } = await pool.query(
      'select id, name, project, disabled, created_at from api_keys order by id',
    )
    console.table(rows)
    break
  }
  case 'disable': {
    await pool.query('update api_keys set disabled = true where id = $1', [Number(args[0])])
    console.log('disabled', args[0])
    break
  }
  default:
    console.error(usage)
    process.exitCode = 1
}

await pool.end()

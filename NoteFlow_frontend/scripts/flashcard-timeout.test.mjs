import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const servicePath = path.resolve(scriptDir, '../src/services/flashcard.ts')
const serviceSource = fs.readFileSync(servicePath, 'utf8')
const nginxPath = path.resolve(scriptDir, '../../nginx/default.conf')
const nginxSource = fs.readFileSync(nginxPath, 'utf8')

assert.match(
  serviceSource,
  /request\.post\(\s*['"]\/flashcards\/generate['"]\s*,\s*data\s*,\s*\{\s*timeout:\s*120000\s*\}\s*\)/,
  'flashcard generation must allow enough time for a synchronous LLM response',
)

assert.match(
  nginxSource,
  /location \/api\/ \{[\s\S]*?proxy_read_timeout\s+120s;/,
  'the production API proxy must wait as long as the frontend for flashcard generation',
)

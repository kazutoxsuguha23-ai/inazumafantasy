import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toAuthEmail, usernameError, passwordError } from './username.ts'

test('el nombre se normaliza y se convierte en dirección interna', () => {
  assert.equal(toAuthEmail('  Mark_10 '), 'mark_10@jugadores.inazuma.invalid')
})

test('se rechazan nombres no válidos', () => {
  for (const malo of ['ab', 'con espacio', 'a@b.com', 'ñandú', 'x'.repeat(21)]) assert.ok(usernameError(malo), malo)
  assert.equal(usernameError('Axel_9'), null)
})

test('la contraseña tiene longitud mínima y máxima', () => {
  assert.ok(passwordError('1234567'))
  assert.ok(passwordError('á'.repeat(37)))
  assert.equal(passwordError('12345678'), null)
})

// Production tests run an HTTP listener, but the application needs no outbound sockets.
import { Socket } from 'node:net'

Socket.prototype.connect = function () {
  console.error('Blocked outbound connection')
  throw new Error('Offline test')
}

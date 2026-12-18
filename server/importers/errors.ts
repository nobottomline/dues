/** A statement file Dues cannot take, in words for its owner (422). */
export class StatementError extends Error {}

/**
 * The server cannot read the file now, through no fault of the file:
 * other statements are being read (503, try again).
 */
export class StatementBusyError extends StatementError {
  constructor() {
    super("The server is busy reading statements: try again shortly")
  }
}

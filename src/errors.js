// Fehler, deren Text der Nutzer sehen darf. Alles andere landet nur im Log.
export class UserError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

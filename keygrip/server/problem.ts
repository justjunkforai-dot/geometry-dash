/** An error whose message is meant for the person using the app. Anything else becomes a generic 500. */
export class Problem extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'Problem';
    this.status = status;
  }
}

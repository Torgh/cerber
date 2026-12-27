/** A refusal in words for the user; `status` is the HTTP code the API answers with. Any other error is a fault in Cerber. */
export class OpError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

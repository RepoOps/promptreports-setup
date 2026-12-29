// 19.8: after a key is in the vault, name the file that still holds it and offer to
// rotate it through the secrets rotation function. That function is built in its own
// change (openspec wp-251 section 6 and 8: server side execution and batch rotation,
// on top of the wp-88 tool request_secret_rotation). It is not built yet, so this is a
// thin interface that fails closed. `setup` never deletes or edits a .env file.
import { safeText } from "./safe.mjs";

export const ROTATION_FUNCTION = "request_secret_rotation";

export class RotationUnavailable extends Error {
  constructor() {
    super("Rotation is not available yet: the secrets rotation function (wp-251) is not built. The key stays in your file. Rotate it by hand at the provider, and nothing was changed.");
    this.code = "ROTATION_UNAVAILABLE";
  }
}

/** rotator: { rotate({ name }) } supplied by the rotation change when it ships. */
export async function offerRotation({ rotator, names, file }) {
  const lines = names.map((n) => `  ${safeText(n)} is still in ${safeText(file, 200)}; setup does not edit or delete it.`);
  if (!rotator || typeof rotator.rotate !== "function") return { available: false, lines, message: new RotationUnavailable().message };
  return { available: true, lines, rotate: (name) => rotator.rotate({ name }) };
}

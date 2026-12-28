import { api, ApiError } from "./api";
import { forgetChats } from "./chat";

/** Saves what is still open, then signs out. Fails when the server cannot be reached: only it can end the session. */
export async function signOut(saves: { flush: () => Promise<void> }) {
  await saves.flush();
  try {
    await api.auth.logout();
  } catch (e) {
    // The session is over already.
    if (!(e instanceof ApiError && e.status === 401)) throw e;
  }
  forgetChats();
}

import { currentUser, homeOf } from "../core/guard.js";
import { ensureSeeded } from "../core/seed.js";

const user = currentUser();

if (user && user.role === "PATIENT") {
  location.replace(homeOf("PATIENT"));
} else if (user) {
  location.replace("/login.html");
} else {
  ensureSeeded().finally(() => location.replace("/login.html"));
}

import "./ui/style.css";
import { signIn } from "./net/firebase";
import { showHome } from "./ui/home";
import { showRoom } from "./ui/room";
import { T } from "./ui/i18n";

const ui = document.getElementById("ui")!;

async function route() {
  const user = await signIn();
  const match = location.hash.match(/^#\/room\/([\w-]+)/);
  if (match) showRoom(ui, user.uid, match[1]);
  else showHome(ui, user.uid);
}

window.addEventListener("hashchange", () => location.reload());
route().catch((e) => {
  ui.innerHTML = `<div class="panel center"><h2>${T.couldNotConnect}</h2><p>${String(e?.message ?? e)}</p></div>`;
});

import "./ui/style.css";
import { signIn } from "./net/firebase";
import { showHome } from "./ui/home";
import { showRoom } from "./ui/room";
import { T, lang } from "./ui/i18n";
import { setupTooltips } from "./ui/tooltip";

const ui = document.getElementById("ui")!;
document.documentElement.lang = lang === "pt" ? "pt-BR" : "en";
document.getElementById("scene")!.setAttribute("aria-label", T.board);
setupTooltips();

async function route() {
  const user = await signIn();
  const match = location.hash.match(/^#\/room\/([\w-]+)/);
  if (match) showRoom(ui, user.uid, match[1]);
  else showHome(ui, user.uid);
}

window.addEventListener("hashchange", () => location.reload());
route().catch((e) => {
  ui.innerHTML = `<main class="panel center"><h1>${T.couldNotConnect}</h1><p>${String(e?.message ?? e)}</p></main>`;
});

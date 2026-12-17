import { commands } from "vitest/browser";
import { it } from "vitest";
const out: any = {};
it("probe", async () => {
    const host = document.createElement("div");
    host.innerHTML = `<span id=w style="display:inline-flex"><img id=im src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='40'/%3E"></span>
      <div id=m style="width:30ch;font:16px/20px monospace"><span id=ms>${"lorem ".repeat(14)}</span></div><span id=one style="font:16px/20px monospace">lorem</span>`;
    document.body.appendChild(host);
    const im = document.getElementById("im") as HTMLImageElement;
    await im.decode().catch(() => {});
    out.img = [im.naturalWidth, im.naturalHeight, document.getElementById("w")!.clientWidth, document.getElementById("w")!.clientHeight];
    out.mono = [document.getElementById("m")!.getBoundingClientRect().width, document.getElementById("one")!.getBoundingClientRect().width, document.getElementById("ms")!.getClientRects().length];
    await commands.writeFile("./test-output/probe.json", JSON.stringify(out, null, 1));
});

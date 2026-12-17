const fs = require("node:fs");
const sharp = require("sharp");
async function assets() {
  const dir = "build/AIRewind.iconset";
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync("build/licenses", { recursive: true });
  const ui = "app/ui/";
  for (const size of [16, 32, 128, 256, 512])
    for (const scale of [1, 2])
      await sharp("assets/mark.svg")
        .resize(size * scale)
        .png()
        .toFile(
          dir +
            "/icon_" +
            size +
            "x" +
            size +
            (scale === 2 ? "@2x" : "") +
            ".png",
        );
  for (const scale of [1, 2])
    await sharp(
      Buffer.from(
        '<svg width="72" height="72" xmlns="http://www.w3.org/2000/svg"><path d="M12 22a28 28 0 1 1 0 28M9 6v19h18" stroke="black" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M20 36l15-10v20zm17 0 15-10v20z"/></svg>',
      ),
    )
      .resize(18 * scale)
      .png()
      .toFile(ui + "trayTemplate" + (scale === 2 ? "@2x" : "") + ".png");
  for (const font of ["dm-sans", "newsreader"]) {
    const dir = "node_modules/@fontsource-variable/" + font;
    fs.copyFileSync(
      dir + "/files/" + font + "-latin-wght-normal.woff2",
      ui + font + ".woff2",
    );
    fs.copyFileSync(dir + "/LICENSE", "build/licenses/" + font + ".txt");
  }
  const names =
    "history bookmark settings search shield-check hard-drive sparkles chevron-left chevron-right chevron-down clock-3 trash-2 monitor pause play square sliders-horizontal x plus lock-keyhole calendar-days arrow-up arrow-right circle-help file-text image check filter scan-text panels-top-left zoom-in zoom-out keyboard".split(
      " ",
    );
  const icons = {};
  for (const name of names)
    icons[name] = fs
      .readFileSync("node_modules/lucide-static/icons/" + name + ".svg", "utf8")
      .replace(/<!--[\s\S]*?-->/g, "");
  fs.writeFileSync(ui + "icons.js", "const icons=" + JSON.stringify(icons));
  fs.copyFileSync(
    "node_modules/lucide-static/LICENSE",
    "build/licenses/lucide.txt",
  );
  for (const name of ["mark", "first"])
    fs.copyFileSync("assets/" + name + ".svg", ui + name + ".svg");
}
assets();

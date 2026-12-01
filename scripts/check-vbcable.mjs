// npm run dist: the VB-CABLE pack must be unpacked into installer/vbcable first (VB-Audio's
// VBCABLE_Driver_Pack*.zip from https://vb-audio.com/Cable/, unchanged). See installer/vbcable/README.md.
import fs from "node:fs";
const need = "installer/vbcable/VBCABLE_Setup_x64.exe";
if (!fs.existsSync(need)) {
  console.error(`missing ${need}: unzip VB-Audio's VBCABLE_Driver_Pack (https://vb-audio.com/Cable/) into installer/vbcable/`);
  process.exit(1);
}
console.log("VB-CABLE pack found:", fs.readdirSync("installer/vbcable").filter((f) => f !== "README.md").length, "files");

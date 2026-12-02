// ctest fixture: writes generated WAVs into $MM_TEST_MEDIA (no ffmpeg needed).
import { sys, ui, sineWav } from "./lib.js";

const dir = ui.env("MM_TEST_MEDIA");
if (!dir) {
  console.log("MM_TEST_MEDIA not set");
  ui.quit(2);
} else {
  const ok =
    sys.mkdir(dir + "/sub") &&
    sys.writeFile(dir + "/a_tone.wav", sineWav(440, 2.0)) &&
    sys.writeFile(dir + "/b_tone.wav", sineWav(660, 1.0)) &&
    sys.writeFile(dir + "/notes.txt", "not audio") &&
    sys.writeFile(dir + "/sub/c_tone.wav", sineWav(880, 1.0));
  console.log(ok ? "fixtures written to " + dir : "FAILED writing fixtures");
  ui.quit(ok ? 0 : 1);
}

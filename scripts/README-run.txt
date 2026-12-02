mmplayer (Linux x86_64)

Run:      ./run.sh ~/Music        (folder optional; otherwise click "Open folder")
Missing libs? On Arch:  sudo pacman -S --needed sdl3 libpulse pipewire
(libSDL3 is bundled in lib/, but the system package is fine too.)
Needs also: alsa-lib, curl (system).
Headless check: SDL_VIDEODRIVER=dummy MMPLAYER_VERIFY=1 ./run.sh
Licenses: LICENSES/ (mmplayer MIT; libmpv/FFmpeg LGPL - dynamically loaded; drawgui MIT; SDL3 zlib).

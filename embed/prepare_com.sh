DEV_DIR="./dev"
PTY="$DEV_DIR/virtual-tty"

mkdir -p "$DEV_DIR"

[ -e "$PTY" ] && rm -f "$PTY"

nohup socat PTY,link="$PTY",raw,echo=0 SYSTEM:"cat" >/dev/null 2>&1 &
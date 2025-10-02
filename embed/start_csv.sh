./module2 \
  --type csv \
  --file ./data \
  --folder 1 \
  --condition regular \
  --pty /dev/ttyS0 \
  --baud 1200 \
  --repeat 1 \
  --interrupts 0

# kill $SOCAT_PID

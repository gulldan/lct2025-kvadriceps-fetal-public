./module2 \
  --type wfdb \
  --file ./physionet.org/files/ctu-uhb-ctgdb/1.0.0 \
  --folder 1001 \
  --pty /dev/ttyS0 \
  --baud 1200 \
  --repeat 1 \
  --interrupts 0

# kill $SOCAT_PID

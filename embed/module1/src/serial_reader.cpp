#include "serial_reader.hpp"
#include <termios.h>
#include <fcntl.h>
#include <unistd.h>
#include <errno.h>
#include <string.h>
#include <sys/select.h>
#include <iostream>

SerialReader::SerialReader(std::string device, int baud)
    : device_(std::move(device)), baud_(baud) {}

SerialReader::~SerialReader() {
    stop();
    if (fd_ != -1) {
        ::close(fd_);
        fd_ = -1;
    }
}

static speed_t to_speed(int baud) {
    switch (baud) {
        case 1200: return B1200;
        case 9600: return B9600;
        case 19200: return B19200;
        case 38400: return B38400;
        case 57600: return B57600;
        case 115200: return B115200;
        default: return B115200;
    }
}

bool SerialReader::configure_port() {
    struct termios tty {};
    if (tcgetattr(fd_, &tty) != 0) {
        std::cerr << "tcgetattr failed: " << strerror(errno) << "\n";
        return false;
    }

    cfmakeraw(&tty);
    cfsetispeed(&tty, to_speed(baud_));
    cfsetospeed(&tty, to_speed(baud_));

    tty.c_cflag |= (CLOCAL | CREAD); 
    tty.c_cflag &= ~CSTOPB;
    tty.c_cflag &= ~CSIZE;
    tty.c_cflag |= CS8;
    tty.c_cflag &= ~PARENB;

    if (tcsetattr(fd_, TCSANOW, &tty) != 0) {
        std::cerr << "tcsetattr failed: " << strerror(errno) << "\n";
        return false;
    }

    tcflush(fd_, TCIFLUSH);
    return true;
}

bool SerialReader::open() {
    fd_ = ::open(device_.c_str(), O_RDWR | O_NOCTTY | O_NONBLOCK);
    if (fd_ < 0) {
        std::cerr << "Failed open serial " << device_ << ": " << strerror(errno) << "\n";
        return false;
    }
    return configure_port();
}

void SerialReader::run_loop(const OnLineCb& cb) {
    running_ = true;
    std::string buffer;
    constexpr size_t READ_CHUNK = 256;
    char tmp[READ_CHUNK];

    while (running_) {
        fd_set rfds;
        FD_ZERO(&rfds);
        FD_SET(fd_, &rfds);

        timeval tv {1, 0};
        int rv = select(fd_ + 1, &rfds, nullptr, nullptr, &tv);
        if (rv > 0 && FD_ISSET(fd_, &rfds)) {
            ssize_t n = ::read(fd_, tmp, READ_CHUNK);
            if (n > 0) {
                buffer.append(tmp, tmp + n);

                size_t pos;
                while ((pos = buffer.find('\n')) != std::string::npos) {
                    std::string line = buffer.substr(0, pos);
                    if (!line.empty() && line.back() == '\r')
                        line.pop_back();
                    cb(line);
                    buffer.erase(0, pos + 1);
                }
            } else if (n == 0) {
                std::cerr << "Serial EOF\n";
                running_ = false;
            } else if (errno != EAGAIN && errno != EINTR) {
                std::cerr << "Serial read error: " << strerror(errno) << "\n";
                running_ = false;
            }
        }
    }
}

void SerialReader::stop() {
    running_ = false;
}
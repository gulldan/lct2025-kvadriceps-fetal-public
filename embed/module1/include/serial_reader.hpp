#pragma once
#include <string>
#include <functional>
#include <atomic>

class SerialReader {
public:
    using OnLineCb = std::function<void(const std::string&)>;

    SerialReader(std::string device, int baud);
    ~SerialReader();

    SerialReader(const SerialReader&) = delete;
    SerialReader& operator=(const SerialReader&) = delete;

    bool open();
    void run_loop(const OnLineCb& cb);
    void stop();
    
private:
    std::string device_;
    int baud_;
    int fd_{-1};
    std::atomic<bool> running_{false};

    bool configure_port();
};
#pragma once
#include <string>
#include "fetal.grpc.pb.h"

class GrpcClient {
public:
    enum class ConnectResult { Ok, HandshakeFailed, ChannelFailed};

    GrpcClient(const std::string& server_addr, std::string device_id, double samp_per_sec, bool use_tls);
    ~GrpcClient();

    ConnectResult connect();
    bool send_sample(fetal::Sample s);
    void shutdown();
    const std::string& address() const;

private:
    struct Impl;
    std::unique_ptr<Impl> impl_; 

    bool setup_channel();
    bool do_handshake();
    void start_worker();
};

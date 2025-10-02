#include "grpc_client.hpp"
#include <grpcpp/grpcpp.h>
#include <google/protobuf/timestamp.pb.h>

#include <iostream>
#include <thread>
#include <mutex>
#include <condition_variable>
#include <queue>
#include <atomic>
#include <fstream>
#include <chrono>
#include <optional>

template <typename T>
class BoundedQueue {
public:
    explicit BoundedQueue(size_t max_size) : max_size_(max_size) {}

    bool push(T item) {
        std::lock_guard<std::mutex> lk(m_);
        if (q_.size() >= max_size_) {
            return false; 
        }
        q_.push(std::move(item));
        cv_.notify_one();
        return true;
    }

    std::optional<T> pop(std::atomic<bool>& running) {
        std::unique_lock<std::mutex> lk(m_);
        cv_.wait(lk, [&] { return !q_.empty() || !running; });
        if (q_.empty()) return std::nullopt;
        T item = std::move(q_.front());
        q_.pop();
        return item;
    }

    void notify_all() {
        cv_.notify_all();
    }

private:
    std::mutex m_;
    std::condition_variable cv_;
    std::queue<T> q_;
    size_t max_size_;
};

std::string read_file(const std::string &path) {
    std::ifstream f(path, std::ios::binary);
    if (!f) return {};
    return std::string((std::istreambuf_iterator<char>(f)),
                       std::istreambuf_iterator<char>());
}

struct GrpcClient::Impl {
    std::string addr;
    std::string device_id;
    double samp_per_sec{0};
    std::unique_ptr<fetal::FetalStream::Stub> stub;
    std::thread worker;
    BoundedQueue<fetal::Sample> q{1000}; 
    std::atomic<bool> running{false};
    bool use_tls{true};

    Impl(const std::string& a, std::string dev, double sps, bool tls)
        : addr(a), device_id(std::move(dev)), samp_per_sec(sps), use_tls(tls) {}
};

GrpcClient::GrpcClient(const std::string& server_addr,
                       std::string device_id,
                       double samp_per_sec,
                       bool use_tls)
    : impl_(std::make_unique<Impl>(server_addr, std::move(device_id), samp_per_sec, use_tls)) {}

GrpcClient::~GrpcClient() {
    shutdown();
}

GrpcClient::ConnectResult GrpcClient::connect() {
    if (!setup_channel()) {
        return ConnectResult::ChannelFailed;
    }
    if (!do_handshake()) {
        return ConnectResult::HandshakeFailed;
    }
    start_worker();
    return ConnectResult::Ok;
}

bool GrpcClient::setup_channel() {
    std::shared_ptr<grpc::ChannelCredentials> creds;
    if (impl_->use_tls) {
        std::string server_cert = read_file("/app/server_certs/server.crt");
        grpc::SslCredentialsOptions ssl_opts;
        ssl_opts.pem_root_certs = server_cert;
        creds = grpc::SslCredentials(ssl_opts);
    } else {
        creds = grpc::InsecureChannelCredentials();
    }

    std::cout << "[GrpcClient] Connecting to " << impl_->addr
              << (impl_->use_tls ? " with TLS" : " without TLS") << std::endl;

    auto channel = grpc::CreateChannel(impl_->addr, creds);
    impl_->stub = fetal::FetalStream::NewStub(channel);

    return impl_->stub != nullptr;
}

bool GrpcClient::do_handshake() {
    grpc::ClientContext ctx;
    fetal::HandshakeRequest req;
    req.set_device_id(impl_->device_id);
    req.set_protocol("Massive COCK");
    req.set_samp_per_sec(static_cast<float>(impl_->samp_per_sec));

    auto now = std::chrono::system_clock::now();
    auto secs = std::chrono::time_point_cast<std::chrono::seconds>(now);
    auto nanos = std::chrono::duration_cast<std::chrono::nanoseconds>(now - secs);

    auto* ts = req.mutable_hs_timestamp();
    ts->set_seconds(secs.time_since_epoch().count());
    ts->set_nanos(static_cast<int32_t>(nanos.count()));

    fetal::HandshakeResponse resp;
    grpc::Status status = impl_->stub->Handshake(&ctx, req, &resp);

    if (!status.ok() || !resp.ok()) {
        std::cerr << "[GrpcClient] Handshake failed for " << impl_->addr
                  << ": " << status.error_message() << " | "
                  << resp.message() << std::endl;
        return false;
    }

    std::cout << "[GrpcClient] Handshake OK for " << impl_->addr
              << ": " << resp.message() << std::endl;
    return true;
}

void GrpcClient::start_worker() {
    impl_->running = true;
    impl_->worker = std::thread([this]() {
        grpc::ClientContext ctx;
        fetal::Ack ack;
        auto writer = impl_->stub->SendSamples(&ctx, &ack);

        while (impl_->running) {
            auto item = impl_->q.pop(impl_->running);
            if (!item) break; 

            bool ok = writer->Write(*item);
            if (!ok) {
                std::cerr << "Write failed!" << std::endl;
                impl_->running = false;
                break;
            } else {
                std::cout << "Sent sample: "
                          << item->channel() << " = " << item->value()
                          << " at " << item->time_sec() << std::endl;
            }
        }

        writer->WritesDone();
        grpc::Status s = writer->Finish();
        std::cout << "Stream finished. OK=" << s.ok() << std::endl;
    });
}

bool GrpcClient::send_sample(fetal::Sample s) {
    return impl_->q.push(std::move(s));
}

void GrpcClient::shutdown() {
    if (!impl_ || !impl_->running.exchange(false)) return;
    impl_->q.notify_all();
    if (impl_->worker.joinable()) {
        impl_->worker.join();
    }
}

const std::string& GrpcClient::address() const {
    return impl_->addr;
}

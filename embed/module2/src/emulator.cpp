#include <fstream>
#include <thread>
#include <chrono>
#include <iostream>
#include <string>
#include <vector>
#include <set>
#include <fcntl.h>
#include <unistd.h>
#include <charconv> 
#include <algorithm>
#include <cstdlib>
#include <sys/stat.h>
#include <termios.h>
#include <filesystem>
#include <random>
#include <utility>

extern "C" {
#include <wfdb/wfdb.h>
#include <wfdb/ecgcodes.h>
}

namespace fs = std::filesystem;

struct Sample {
    double time_sec;
    double bpm;
    double uterus;
};

void apply_interrupts(std::vector<Sample>& data) {
    if (data.empty()) return;

    std::mt19937 rng(std::random_device{}());
    std::uniform_int_distribution<int> n_interrupts(3, 5);
    std::uniform_int_distribution<int> dur_sec(10, 300); 
    std::uniform_real_distribution<double> bpm_noise(0.0, 5.0);
    std::uniform_real_distribution<double> uterus_noise(0.0, 2.0);

    int count = n_interrupts(rng);
    double max_time = data.back().time_sec;

    std::uniform_real_distribution<double> start_time_dist(0.0, std::max(0.0, max_time - 300.0));

    for (int i = 0; i < count; ++i) {
        double start_t = start_time_dist(rng);
        double duration = dur_sec(rng);
        double end_t = std::min(start_t + duration, max_time);

        auto start_it = std::lower_bound(data.begin(), data.end(), start_t,
                                         [](const Sample& s, double t){ return s.time_sec < t; });
        auto end_it = std::lower_bound(data.begin(), data.end(), end_t,
                                       [](const Sample& s, double t){ return s.time_sec < t; });

        std::cout << "[INTERRUPT] #" << (i+1)
                  << " | start=" << start_t << "s"
                  << " end=" << end_t << "s"
                  << " (dur=" << duration << "s)" << std::endl;

        for (auto it = start_it; it != end_it; ++it) {
            it->bpm = bpm_noise(rng);
            it->uterus = uterus_noise(rng);
        }
    }
}



void stream_samples(std::vector<Sample> samples, int fd, bool interrupts, double target_freq) {
    if (samples.empty()) return;

    if (target_freq > 0.0) {
        const double dt = 1.0 / target_freq;
        const double start_t = samples.front().time_sec;
        for (size_t i = 0; i < samples.size(); ++i) {
            samples[i].time_sec = start_t + static_cast<double>(i) * dt;
        }
    }

    if (interrupts) {
        apply_interrupts(samples);
    }

    bool first = true;
    double prev_t = samples.front().time_sec;
    for (const auto& s : samples) {
        if (!first) {
            double delta = s.time_sec - prev_t;
            if (delta > 0) {
                std::this_thread::sleep_for(std::chrono::duration<double>(delta));
            }
        }
        first = false;
        prev_t = s.time_sec;

        std::string out1 = std::to_string(s.time_sec) + "," + std::to_string(s.bpm) + ",bpm\n";
        std::string out2 = std::to_string(s.time_sec) + "," + std::to_string(s.uterus) + ",uterus\n";
        if (write(fd, out1.c_str(), out1.size()) < 0) { perror("write"); return; }
        if (write(fd, out2.c_str(), out2.size()) < 0) { perror("write"); return; }
    }
}


std::vector<std::pair<double,double>> read_csv_channel(const fs::path& file_path) {
    std::vector<std::pair<double,double>> res;
    res.reserve(1000); 
    std::ifstream ifs(file_path);
    if (!ifs.is_open()) return res;

    std::string line;
    while (std::getline(ifs, line)) {
        if (line.empty() || line.find("time_sec") != std::string::npos) continue;
        size_t comma = line.find(',');
        if (comma == std::string::npos) continue;

        double t{}, v{};
        auto [p1, ec1] = std::from_chars(line.data(), line.data() + comma, t);
        auto [p2, ec2] = std::from_chars(line.data() + comma + 1, line.data() + line.size(), v);
        if (ec1 != std::errc() || ec2 != std::errc()) {
            std::cerr << "Warning: invalid line: " << line << "\n";
            continue;
        }
        res.emplace_back(t, v);
    }
    return res;
}

std::vector<fs::path> list_csv_files(const fs::path& folder_path) {
    std::vector<fs::path> files;
    if (!fs::exists(folder_path) || !fs::is_directory(folder_path)) return files;

    for (auto& f : fs::directory_iterator(folder_path)) {
        if (f.path().extension() == ".csv") {
            files.push_back(f.path());
        }
    }
    std::sort(files.begin(), files.end());
    return files;
}

std::vector<Sample> read_csv_file(const fs::path& bpm_file, const fs::path& uterus_file) {
    std::vector<Sample> samples;
    auto bpm_series = read_csv_channel(bpm_file);
    auto uterus_series = read_csv_channel(uterus_file);

    std::set<double> timestamps;
    for (auto& s : bpm_series) timestamps.insert(s.first);
    for (auto& s : uterus_series) timestamps.insert(s.first);

    auto interpolate = [](const std::vector<std::pair<double,double>>& vec, double t) {
        if (vec.empty()) return 0.0;
        if (t <= vec.front().first) return vec.front().second;
        if (t >= vec.back().first) return vec.back().second;
        auto it = std::lower_bound(vec.begin(), vec.end(), t,
            [](const std::pair<double,double>& p, double val){ return p.first < val; });
        if (it == vec.begin()) return it->second;
        auto prev_it = std::prev(it);
        double t0 = prev_it->first, t1 = it->first;
        double v0 = prev_it->second, v1 = it->second;
        return v0 + (v1 - v0) * (t - t0) / (t1 - t0);
    };

    for (double t : timestamps) {
        double bpm_val = interpolate(bpm_series, t);
        double uterus_val = interpolate(uterus_series, t);
        samples.push_back({t, bpm_val, uterus_val});
    }
    std::sort(samples.begin(), samples.end(), [](const Sample& a, const Sample& b){ return a.time_sec < b.time_sec; });
    return samples;
}

std::vector<Sample> read_wfdb(const std::string& base_path, const std::string& record_name) {
    std::vector<Sample> samples;

    fs::path record_path = fs::path(base_path) / record_name;
    fs::path hea_file = record_path;
    hea_file += ".hea";
    if (!fs::exists(hea_file)) {
        std::cerr << "WFDB record not found (missing .hea): " << hea_file << "\n";
        return samples;
    }

    WFDB_Siginfo si[WFDB_MAXSIG] = {0};
    std::string record_str = (fs::path(base_path) / record_name).string();

    int n = isigopen(const_cast<char*>(record_str.c_str()), si, WFDB_MAXSIG);
    if (n < 1) {
        std::cerr << "Cannot open WFDB record: " << record_str << "\n";
        return samples;
    }

    int bpm_index = -1, uterus_index = -1;
    for (int i = 0; i < n; ++i) {
        std::string name = si[i].desc ? si[i].desc : si[i].fname;
        std::transform(name.begin(), name.end(), name.begin(), ::tolower);
        if (name.find("fhr") != std::string::npos) bpm_index = i;
        if (name.find("uc") != std::string::npos) uterus_index = i;
    }

    WFDB_Sample* vec = new WFDB_Sample[n];
    long long t = 0;
    while (getvec(vec) > 0) {
        double dt = 1.0 / sampfreq(NULL);
        double bpm_val = bpm_index >= 0 ? (vec[bpm_index] - si[bpm_index].baseline) / si[bpm_index].gain : 0.0;
        double uterus_val = uterus_index >= 0 ? (vec[uterus_index] - si[uterus_index].baseline) / si[uterus_index].gain : 0.0;
        samples.push_back({ t * dt, bpm_val, uterus_val });
        ++t;
    }

    delete[] vec;
    wfdbquit();
    return samples;
}

bool setup_uart(int fd, int baud) {
    struct termios tty{};
    if(tcgetattr(fd,&tty)!=0){ perror("tcgetattr"); return false; }
    cfmakeraw(&tty);
    speed_t speed;
    switch(baud){ case 1200: speed=B1200; break; case 9600: speed=B9600; break;
        case 19200: speed=B19200; break; case 38400: speed=B38400; break; case 57600: speed=B57600; break;
        case 115200: speed=B115200; break; default: speed=B9600; break; }
    cfsetospeed(&tty,speed); cfsetispeed(&tty,speed);
    tty.c_cflag |= (CLOCAL | CREAD);
    tty.c_cflag &= ~PARENB; tty.c_cflag &= ~CSTOPB;
    tty.c_cflag &= ~CSIZE; tty.c_cflag |= CS8;
    tty.c_lflag &= ~(ICANON | ECHO | ECHOE | ISIG);
    tty.c_oflag &= ~OPOST;
    return tcsetattr(fd,TCSANOW,&tty)==0;
}

bool start_socat(const std::string& pty_path) {
    struct stat existing{};
    if (stat(pty_path.c_str(), &existing) == 0 && S_ISCHR(existing.st_mode)) {
        std::cerr << "Reusing existing PTY at " << pty_path << ", skipping socat" << std::endl;
        return true;
    }

    std::string cmd = "socat -d -d PTY,link=" + pty_path + ",raw,echo=0,waitslave SYSTEM:'tee /dev/tty' &";
    if(std::system(cmd.c_str())!=0){ std::cerr<<"Error starting socat\n"; return false; }
    int waited=0;
    while(waited<3000){
        struct stat st{};
        if(stat(pty_path.c_str(),&st)==0) return true;
        std::this_thread::sleep_for(std::chrono::milliseconds(50));
        waited+=50;
    }
    std::cerr << "PTY not created by socat\n";
    return false;
}

void run_emulator_csv(const std::vector<fs::path>& bpm_files,
                      const std::vector<fs::path>& uterus_files,
                      int fd, bool repeat, bool interrupts,
                      double target_freq) {
    if (bpm_files.empty() || uterus_files.empty()) {
        std::cerr << "No CSV files found\n"; return;
    }
    size_t file_idx = 0;
    do {
        const auto& bpm_file = bpm_files[file_idx % bpm_files.size()];
        const auto& uterus_file = uterus_files[file_idx % uterus_files.size()];
        std::cerr << "Playing files: " << bpm_file << " + " << uterus_file << "\n";

        auto samples = read_csv_file(bpm_file, uterus_file);
        if (samples.empty()) {
            std::cerr << "Empty file\n";
        } else {
            stream_samples(std::move(samples), fd, interrupts, target_freq);
        }

        file_idx++;
        if (!repeat && file_idx >= bpm_files.size()) break;
    } while (repeat || file_idx < bpm_files.size());
}

void run_emulator_wfdb(const std::string& base_path, const std::string& record_name,
                       int fd, bool repeat, bool interrupts,
                       double target_freq) {
    do {
        auto samples = read_wfdb(base_path, record_name);
        if (samples.empty()) {
            std::cerr << "WFDB empty\n"; 
            return;
        }
        stream_samples(std::move(samples), fd, interrupts, target_freq);
    } while (repeat);
}

int main(int argc,char** argv){
    if(argc<7){ 
        std::cerr<<"Usage: "<<argv[0]<<" --type <csv|wfdb> --file <path> --folder <num> --pty <pty> --baud <baud> "
                    "[--repeat 0|1] [--condition <hypoxia|regular>] [--interrupts 0|1] [--freq <Hz>]\n"; 
        return 1; 
    }

    std::string type, file, folder_num, pty, condition="regular";
    int baud=9600; bool repeat=false; bool interrupts=false;
    double target_freq=0.0;

    for(int i=1;i<argc;i+=2){
        std::string arg=argv[i];
        if(arg=="--type") type=argv[i+1];
        else if(arg=="--file") file=argv[i+1];
        else if(arg=="--folder") folder_num=argv[i+1];
        else if(arg=="--pty") pty=argv[i+1];
        else if(arg=="--baud") baud=std::stoi(argv[i+1]);
        else if(arg=="--repeat") repeat=argv[i+1]=="1";
        else if(arg=="--condition") condition=argv[i+1];
        else if(arg=="--interrupts") interrupts=argv[i+1]=="1";
        else if(arg=="--freq") target_freq=std::stod(argv[i+1]);
        else { std::cerr<<"Unknown argument: "<<arg<<"\n"; return 1; }
    }

    if(!start_socat(pty)) return 1;
    int fd = open(pty.c_str(), O_RDWR | O_NOCTTY);
    if(fd<0){ perror("open"); return 1; }
    if(!setup_uart(fd, baud)){ std::cerr<<"Failed to setup UART\n"; return 1; }

    if(type=="csv") {
        fs::path folder_path = fs::path(file) / condition / folder_num;
        auto bpm_files = list_csv_files(folder_path / "bpm");
        auto uterus_files = list_csv_files(folder_path / "uterus");
        std::thread t(run_emulator_csv, bpm_files, uterus_files, fd, repeat, interrupts, target_freq);
        t.join();
    }
    else if(type=="wfdb") {
        std::thread t(run_emulator_wfdb, file, folder_num, fd, repeat, interrupts, target_freq);
        t.join();
    }
    else { 
        std::cerr<<"Unknown type\n"; 
        return 1; 
    }

    close(fd);
    return 0;
}

#include "ctg_utils.hpp"

#include <algorithm>
#include <numeric>
#include <cmath>
#include <stdexcept>
#include <limits>
#include <iostream>

void ensure_inputs(const CTGSeries& ctg) {
    if (ctg.fs <= 0.0) {
        throw CTGInputError("fs must be > 0");
    }

    if (ctg.t.size() == 0) throw CTGInputError("t is empty");
    if (ctg.fhr.size() == 0) throw CTGInputError("fhr is empty");

    int n = ctg.t.size();
    if (ctg.fhr.size() != n) throw CTGInputError("t and fhr must have same length");
    if (ctg.uc && ctg.uc->size() != n) throw CTGInputError("uc length mismatch");
    if (ctg.mhr && ctg.mhr->size() != n) throw CTGInputError("mhr length mismatch");

    for (int i = 0; i < n; ++i) {
        if (!std::isfinite(ctg.t[i])) throw CTGInputError("t contains NaN/Inf");
    }
    for (int i = 1; i < n; ++i) {
        if (!(ctg.t[i] > ctg.t[i-1])) throw CTGInputError("t must be strictly increasing");
    }

    double step = 1.0 / ctg.fs;
    for (int i = 1; i < n; ++i) {
        double diff = ctg.t[i] - ctg.t[i-1];
        if (std::abs(diff - step) > step * 1e-3) {
            throw CTGInputError("t is not uniform with fs; resample required");
        }
    }
}

int seconds_to_samples(double sec, double fs) {
    return static_cast<int>(std::round(sec * fs));
}

Eigen::VectorXd safe_segment(const Eigen::VectorXd& vec, int start, int length, const char* context) {
    if (length <= 0) {
        std::cerr << "[Eigen][WARN] " << context << ": non-positive length=" << length
                  << " start=" << start << " size=" << vec.size() << std::endl;
        return Eigen::VectorXd();
    }
    if (start < 0 || start > vec.size() - length) {
        std::cerr << "[Eigen][WARN] " << context << ": invalid segment start=" << start
                  << " length=" << length << " size=" << vec.size() << std::endl;
        return Eigen::VectorXd();
    }
    return vec.segment(start, length);
}

Eigen::VectorXd median_filter(const Eigen::VectorXd& x, int win) {
    int n = x.size();
    Eigen::VectorXd y(n);
    if (win <= 1) return x;
    int half = win / 2;
    std::vector<double> buf;
    buf.reserve(win);

    for (int i = 0; i < n; ++i) {
        int start = std::max(0, i - half);
        int end   = std::min(n, i + half + 1);
        buf.clear();
        for (int j = start; j < end; ++j) {
            if (std::isfinite(x[j])) buf.push_back(x[j]);
        }
        if (buf.empty()) { y[i] = std::numeric_limits<double>::quiet_NaN(); continue; }
        std::nth_element(buf.begin(), buf.begin() + buf.size()/2, buf.end());
        y[i] = buf[buf.size()/2];
    }
    return y;
}

Eigen::VectorXd smooth_median(const Eigen::VectorXd& y, double fs, double win_s) {
    int k = seconds_to_samples(win_s, fs);
    if (k <= 1) return y;
    if ((k % 2) == 0) ++k; 
    return median_filter(y, k);
}

std::vector<std::pair<int,int>> label_segments(const std::vector<bool>& mask) {
    std::vector<std::pair<int,int>> segs;
    int n = static_cast<int>(mask.size());
    int start = -1;
    for (int i = 0; i < n; i++) {
        if (mask[i]) {
            if (start == -1) start = i;
        } else if (start != -1) {
            segs.emplace_back(start, i);
            start = -1;
        }
    }
    if (start != -1) segs.emplace_back(start, n);
    return segs;
}

std::vector<std::pair<int,int>> merge_segments(const std::vector<std::pair<int,int>>& segs, int max_gap) {
    if (segs.empty()) return {};
    auto items = segs;
    std::sort(items.begin(), items.end());
    std::vector<std::pair<int,int>> merged;
    merged.push_back(items[0]);
    for (size_t i = 1; i < items.size(); i++) {
        if (items[i].first - merged.back().second <= max_gap) {
            merged.back().second = std::max(merged.back().second, items[i].second);
        } else {
            merged.push_back(items[i]);
        }
    }
    return merged;
}

std::vector<bool> mask_from_segments(int n, const std::vector<std::pair<int,int>>& segs) {
    std::vector<bool> mask(n, false);
    for (auto s : segs) {
        int a = std::max(0, s.first);
        int b = std::min(n, s.second);
        for (int i = a; i < b; ++i) mask[i] = true;
    }
    return mask;
}

std::vector<std::pair<int,int>> grow_segments(const std::vector<std::pair<int,int>>& segs, int n, int pad) {
    std::vector<std::pair<int,int>> out;
    for (auto s : segs) {
        int ns = std::max(0, s.first - pad);
        int ne = std::min(n, s.second + pad);
        out.emplace_back(ns, ne);
    }
    return merge_segments(out, 1);
}

Eigen::VectorXd gaussian_smooth(const Eigen::VectorXd& x, double sigma, bool /*normalize_edges*/) {
    if (sigma <= 0.0) {
        return x;
    }
    int radius = std::max(1, static_cast<int>(std::ceil(3.0 * sigma)));
    int kernel_size = 2 * radius + 1;
    Eigen::VectorXd kernel(kernel_size);
    for (int i = -radius; i <= radius; ++i) {
        kernel[i + radius] = std::exp(-0.5 * (i * i) / (sigma * sigma));
    }
    kernel /= kernel.sum();

    Eigen::VectorXd y(x.size());
    for (int i = 0; i < x.size(); ++i) {
        double acc = 0.0;
        for (int k = -radius; k <= radius; ++k) {
            int idx = std::clamp(i + k, 0, static_cast<int>(x.size() - 1));
            acc += kernel[k + radius] * x[idx];
        }
        y[i] = acc;
    }
    return y;
}

double percentile(const Eigen::VectorXd& x, double p) {
    std::vector<double> v(x.data(), x.data()+x.size());
    std::sort(v.begin(), v.end());
    double idx = (p/100.0)*(v.size()-1);
    int i = static_cast<int>(std::floor(idx));
    double frac = idx - i;
    if (i+1 < (int)v.size()) return v[i]*(1-frac) + v[i+1]*frac;
    else return v.back();
}

void find_peaks(const Eigen::VectorXd& x,
                std::vector<int>& peaks,
                std::vector<int>& left_ips,
                std::vector<int>& right_ips,
                int distance,
                double prominence,
                int width)
{
    peaks.clear();
    left_ips.clear();
    right_ips.clear();

    int n = x.size();

    for (int i = 1; i < n - 1; i++) {
        if (x[i] <= x[i-1] || x[i] <= x[i+1]) continue;

        double left_min = x[i];
        for (int l = i; l >= 0; l--) {
            if (x[l] > x[i]) break;
            left_min = std::min(left_min, x[l]);
        }

        double right_min = x[i];
        for (int r = i; r < n; r++) {
            if (x[r] > x[i]) break;
            right_min = std::min(right_min, x[r]);
        }

        double prom = x[i] - std::max(left_min, right_min);
        if (prom < prominence) continue;

        double half_height = x[i] - prom / 2.0;
        int l = i;
        while (l > 0 && x[l] > half_height) l--;
        int r = i;
        while (r < n-1 && x[r] > half_height) r++;

        if ((r - l) < width) continue;

        if (!peaks.empty() && (i - peaks.back()) < distance) {
            if (x[i] > x[peaks.back()]) {
                peaks.back() = i;
                left_ips.back() = l;
                right_ips.back() = r;
            }
            continue;
        }

        peaks.push_back(i);
        left_ips.push_back(l);
        right_ips.push_back(r);
    }
}

double nanmedian(const Eigen::VectorXd& x) {
    std::vector<double> v;
    for (int i=0;i<x.size();i++) if (std::isfinite(x[i])) v.push_back(x[i]);
    if (v.empty()) return std::numeric_limits<double>::quiet_NaN();
    std::sort(v.begin(),v.end());
    size_t n = v.size();
    if (n%2==1) return v[n/2];
    return 0.5*(v[n/2-1]+v[n/2]);
}

double median_in_range(const Eigen::VectorXd& x, double low, double high) {
    std::vector<double> v;
    for (int i = 0; i < x.size(); ++i) {
        if (std::isfinite(x[i]) && x[i] >= low && x[i] <= high) {
            v.push_back(x[i]);
        }
    }
    if (v.empty()) return std::numeric_limits<double>::quiet_NaN();

    std::sort(v.begin(), v.end());
    size_t n = v.size();
    if (n % 2 == 1) return v[n / 2];
    return 0.5 * (v[n / 2 - 1] + v[n / 2]);
}

Eigen::VectorXd interpolate_in_range(const Eigen::VectorXd& t, const Eigen::VectorXd& y,
                                     double low = 50.0, double high = 250.0) {
    int n = y.size();
    Eigen::VectorXd out(n);

    std::vector<double> t_valid, y_valid;
    for (int i = 0; i < n; ++i) {
        if (std::isfinite(y[i]) && y[i] >= low && y[i] <= high) {
            t_valid.push_back(t[i]);
            y_valid.push_back(y[i]);
        }
    }

    if (t_valid.empty()) {
        out.setConstant(std::numeric_limits<double>::quiet_NaN());
        return out;
    }

    int j = 0;
    for (int i = 0; i < n; ++i) {
        double ti = t[i];

        if (ti <= t_valid.front()) {
            out[i] = y_valid.front();
            continue;
        }
        if (ti >= t_valid.back()) {
            out[i] = y_valid.back();
            continue;
        }

        while (j + 1 < t_valid.size() && ti > t_valid[j + 1]) ++j;

        double t0 = t_valid[j];
        double t1 = t_valid[j + 1];
        double y0 = y_valid[j];
        double y1 = y_valid[j + 1];

        double alpha = (ti - t0) / (t1 - t0);
        out[i] = y0 * (1 - alpha) + y1 * alpha;
    }

    return out;
}

Eigen::VectorXd interpolate_nan(const Eigen::VectorXd& t, Eigen::VectorXd& y) {
    return interpolate_in_range(t, y);
}

double median_vec(std::vector<double> vec){
    if (vec.empty()) return std::numeric_limits<double>::quiet_NaN();
    std::sort(vec.begin(), vec.end());
    size_t n = vec.size();
    return (n%2==0) ? 0.5*(vec[n/2-1]+vec[n/2]) : vec[n/2];
}

double sinc(double x) {
    if (std::abs(x) < 1e-12) return 1.0;
    return std::sin(M_PI * x) / (M_PI * x);
}

double hamming(int n, int N) {
    return 0.54 - 0.46 * std::cos(2 * M_PI * n / (N - 1));
}

Eigen::VectorXd firwin(int numtaps, double cutoff_hz, double fs) {
    if (numtaps <= 0) throw std::invalid_argument("numtaps must be > 0");
    if (cutoff_hz <= 0 || cutoff_hz >= fs/2.0) throw std::invalid_argument("cutoff must be in (0, fs/2)");

    Eigen::VectorXd h(numtaps);
    double fc = cutoff_hz / fs; 
    int M = numtaps - 1;
    for (int n = 0; n < numtaps; ++n) {
        double m = n - M/2.0;
        double ideal = 2.0 * fc * sinc(2.0 * fc * m);
        h[n] = ideal * hamming(n, numtaps);
    }
    double sum = h.sum();
    if (sum != 0.0) h /= sum;
    return h;
}

static Eigen::VectorXd reflect_pad(const Eigen::VectorXd &x, int p) {
    int n = x.size();
    Eigen::VectorXd out(n + 2*p);
    if (n == 0) return out;
    for (int i = 0; i < p; ++i) {
        int idx = std::min(n-1, 1 + i);
        out[p-1 - i] = 2.0 * x[0] - x[idx];
    }
    for (int i = 0; i < n; ++i) out[p + i] = x[i];
    for (int i = 0; i < p; ++i) {
        int idx = std::max(0, n-2 - i);
        out[p + n + i] = 2.0 * x[n-1] - x[idx];
    }
    return out;
}

static Eigen::VectorXd lfilter(const Eigen::VectorXd &b, const Eigen::VectorXd &a, const Eigen::VectorXd &x, const Eigen::VectorXd &zi = Eigen::VectorXd()) {
    int n = x.size();
    Eigen::VectorXd y(n);
    y.setZero();
    int nb = b.size();
    int na = a.size();
    int nz = std::max(nb, na) - 1;
    std::vector<double> state(nz, 0.0);
    if (zi.size() == nz) for (int i = 0; i < nz; ++i) state[i] = zi[i];
    double a0 = (a.size() > 0 && a[0] != 0.0) ? a[0] : 1.0;
    for (int i = 0; i < n; ++i) {
        double acc = 0.0;
        for (int j = 0; j < nb; ++j) {
            if (i - j >= 0) acc += b[j] * x[i-j];
            else if (nz > 0) acc += b[j] * state[nz - (j - i)];
        }
        for (int j = 1; j < na; ++j) {
            if (i - j >= 0) acc -= a[j] * y[i-j];
            else if (nz > 0) acc -= a[j] * state[nz - (j - i)];
        }
        y[i] = acc / a0;
    }
    return y;
}

static Eigen::VectorXd lfilter_zi(const Eigen::VectorXd &b, const Eigen::VectorXd &a) {
    int nb = b.size();
    int na = a.size();
    int n = std::max(nb, na);
    if (n <= 1) return Eigen::VectorXd();
    int m = n - 1;
    Eigen::MatrixXd A = Eigen::MatrixXd::Zero(m,m);
    for (int j = 0; j < m; ++j) A(0,j) = -((j+1 < na) ? a[j+1] : 0.0);
    for (int i = 1; i < m; ++i) A(i, i-1) = 1.0;
    Eigen::VectorXd B = Eigen::VectorXd::Zero(m);
    for (int j = 0; j < m; ++j) {
        double bj1 = (j+1 < nb) ? b[j+1] : 0.0;
        double a1 = (j+1 < na) ? a[j+1] : 0.0;
        B[j] = bj1 - b[0] * a1;
    }
    Eigen::MatrixXd I = Eigen::MatrixXd::Identity(m,m);
    Eigen::VectorXd zi = (I - A).colPivHouseholderQr().solve(B);
    double a0 = (a.size() > 0 && a[0] != 0.0) ? a[0] : 1.0;
    zi /= a0;
    return zi;
}

Eigen::VectorXd filtfilt_reflect_padlen(const Eigen::VectorXd& b, const Eigen::VectorXd& a, const Eigen::VectorXd& y, int padlen) {
    int n = y.size();
    if (n <= padlen) return y;
    Eigen::VectorXd padded = reflect_pad(y, padlen);
    Eigen::VectorXd zi = lfilter_zi(b,a);
    Eigen::VectorXd zi_fwd = zi;
    if (zi_fwd.size() > 0) zi_fwd *= padded[0];
    Eigen::VectorXd forward = lfilter(b,a,padded,zi_fwd);
    Eigen::VectorXd rev = forward.reverse();
    Eigen::VectorXd zi_bwd = zi;
    if (zi_bwd.size() > 0) zi_bwd *= rev[0];
    Eigen::VectorXd backward = lfilter(b,a,rev,zi_bwd);
    Eigen::VectorXd result_padded = backward.reverse();
    Eigen::VectorXd trimmed = safe_segment(result_padded, padlen, n, "filtfilt_trim");
    if (trimmed.size() != n) {
        std::cerr << "[Eigen][WARN] filtfilt_trim produced size " << trimmed.size()
                  << " but expected " << n << std::endl;
    }
    return trimmed;
}

Eigen::VectorXd filtfilt(const Eigen::VectorXd& b, const Eigen::VectorXd& a, const Eigen::VectorXd& y) {
    int nb = std::max(1, static_cast<int>(b.size()));
    int na = std::max(1, static_cast<int>(a.size()));
    int n = y.size();
    int padlen = std::min(3 * std::max(nb, na), n - 1);
    return filtfilt_reflect_padlen(b,a,y,padlen);
}

Eigen::VectorXd filtfilt_with_padlen(const Eigen::VectorXd& b, const Eigen::VectorXd& a, const Eigen::VectorXd& y, int padlen) {
    return filtfilt_reflect_padlen(b,a,y,padlen);
}

std::vector<std::pair<double,double>> window_iter(double t0, double t1, double window_s, double step_s) {
    std::vector<std::pair<double,double>> windows;
    double cur = t0;
    while (cur + window_s <= t1 + 1e-9) {
        windows.emplace_back(cur, cur + window_s);
        cur += step_s;
    }
    return windows;
}

double overlap(double a0, double a1, double b0, double b1) {
    return std::max(0.0, std::min(a1, b1) - std::max(a0, b0));
}

double trapz(const Eigen::VectorXd& y, double dx) {
    if(y.size() < 2)
        throw std::invalid_argument("trapz: y.size() must be >= 2");

    double s = 0.0;
    for(int i=0;i<y.size()-1;i++){
        s += 0.5 * (y(i) + y(i+1)) * dx;
    }
    return s;
}


double trapz(const Eigen::VectorXd& y, const Eigen::VectorXd& x) {
    if(y.size() != x.size() || y.size() < 2)
        throw std::invalid_argument("trapz: sizes of x and y must match and be >= 2");

    double s = 0.0;
    for(int i=0;i<y.size()-1;i++){
        double dx = x(i+1) - x(i);
        s += 0.5 * (y(i) + y(i+1)) * dx;
    }
    return s;
}

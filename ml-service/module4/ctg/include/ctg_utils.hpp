#pragma once
#include "ctg_types.hpp"
#include <vector>
#include <utility>
#include <Eigen/Dense>

void ensure_inputs(const CTGSeries& ctg);

int seconds_to_samples(double sec, double fs);

inline bool valid_index_range(int start, int end, int total) {
    return start >= 0 && end >= start && end <= total;
}

inline bool valid_segment(int start, int length, int total) {
    return start >= 0 && length >= 0 && start <= total - length;
}

Eigen::VectorXd smooth_median(const Eigen::VectorXd& y, double fs, double win_s = 3.0);

Eigen::VectorXd safe_segment(const Eigen::VectorXd& vec, int start, int length, const char* context);

std::vector<std::pair<int,int>> label_segments(const std::vector<bool>& mask);

std::vector<std::pair<int,int>> merge_segments(const std::vector<std::pair<int,int>>& segs, int max_gap = 0);

std::vector<bool> mask_from_segments(int n, const std::vector<std::pair<int,int>>& segs);

std::vector<std::pair<int,int>> grow_segments(const std::vector<std::pair<int,int>>& segs, int n, int pad);

Eigen::VectorXd gaussian_smooth(const Eigen::VectorXd& x, double sigma, bool normalize_edges = false);

double percentile(const Eigen::VectorXd& x, double p);

void find_peaks(const Eigen::VectorXd& x,
                std::vector<int>& peaks,
                std::vector<int>& left_ips,
                std::vector<int>& right_ips,
                int distance,
                double prominence,
                int width);

double nanmedian(const Eigen::VectorXd& x);

double median_in_range(const Eigen::VectorXd& x, double low = 50.0, double high = 250.0);

Eigen::VectorXd interpolate_nan(const Eigen::VectorXd& t, Eigen::VectorXd& y);

double median(std::vector<double> vec);

Eigen::VectorXd firwin(int numtaps, double cutoff_hz, double fs);

std::vector<std::pair<double,double>> window_iter(double t0, double t1, double window_s = 600.0, double step_s = 600.0);
double overlap(double a0, double a1, double b0, double b1);

double trapz(const Eigen::VectorXd& y, double dx=1.0);

double trapz(const Eigen::VectorXd& y, const Eigen::VectorXd& x);

Eigen::VectorXd filtfilt(const Eigen::VectorXd& b, const Eigen::VectorXd& a, const Eigen::VectorXd& y);

Eigen::VectorXd filtfilt_with_padlen(const Eigen::VectorXd& b, const Eigen::VectorXd& a, const Eigen::VectorXd& y, int padlen);

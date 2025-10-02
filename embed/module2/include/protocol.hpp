#ifndef PROTOCOL_HPP
#define PROTOCOL_HPP

#include <cstdint>
#include <vector>
#include <cstring>
#include <memory>

constexpr uint8_t BOF = 0xC0;       
constexpr uint8_t EOF_MARK = 0xC1;     
constexpr uint8_t CONTROL_ESCAPE = 0x7D;
constexpr uint8_t ESCAPE_MASK = 0x20;

inline uint16_t crc16_ccitt(const uint8_t* data, size_t len) {
    uint16_t crc = 0xFFFF;
    for (size_t i = 0; i < len; ++i) {
        crc ^= static_cast<uint16_t>(data[i]) << 8;
        for (int k = 0; k < 8; ++k) {
            crc = (crc & 0x8000) ? (crc << 1) ^ 0x1021 : (crc << 1);
        }
    }
    return crc;
}

inline std::vector<uint8_t> hdlc_encode(const std::vector<uint8_t>& payload) {
    uint16_t crc = crc16_ccitt(payload.data(), payload.size());
    std::vector<uint8_t> buf(payload);
    buf.push_back(crc >> 8);
    buf.push_back(crc & 0xFF);

    std::vector<uint8_t> frame;
    frame.reserve(buf.size() * 2 + 2);
    frame.push_back(BOF);
    for (uint8_t b : buf) {
        if (b == BOF || b == EOF_MARK || b == CONTROL_ESCAPE) {
            frame.push_back(CONTROL_ESCAPE);
            frame.push_back(b ^ ESCAPE_MASK);
        } else {
            frame.push_back(b);
        }
    }
    frame.push_back(EOF_MARK);
    return frame;
}

constexpr uint8_t PROTOCOL_ID = 0x11;
constexpr uint8_t MSG_TYPE = 0x01;

struct FrameHdr {
    uint8_t protocol_id{PROTOCOL_ID};
    uint8_t msg_type{MSG_TYPE};
    uint16_t length{0};

    std::vector<uint8_t> serialize(const std::vector<uint8_t>& user_data) const {
        FrameHdr hdr;
        hdr.length = static_cast<uint16_t>(user_data.size());
        std::vector<uint8_t> buf(sizeof(FrameHdr) + user_data.size());
        std::memcpy(buf.data(), &hdr, sizeof(FrameHdr));
        std::memcpy(buf.data() + sizeof(FrameHdr), user_data.data(), user_data.size());
        return buf;
    }
};

constexpr uint8_t SPPDU_VERSION = 0xE1;
constexpr uint16_t SPPDU_LENGTH = 0x0002;

struct SessionHeader {
    uint8_t version{SPPDU_VERSION};
    uint16_t length{SPPDU_LENGTH};

    std::vector<uint8_t> serialize() const {
        std::vector<uint8_t> buf;
        buf.push_back(version);
        buf.push_back(length >> 8);
        buf.push_back(length & 0xFF);
        return buf;
    }
};

enum class APDUType : uint8_t {
    ROIVapdu = 0x01,
    RORSapdu = 0x02,
    ROLRspdu = 0x05,
};

struct ROIVapdu {
    uint16_t invoke_id{0};
    APDUType type{APDUType::ROIVapdu};
    std::vector<uint8_t> payload;

    std::vector<uint8_t> serialize() const {
        std::vector<uint8_t> buf;
        buf.push_back(static_cast<uint8_t>(type));
        buf.push_back(0x00);
        buf.push_back(invoke_id >> 8);
        buf.push_back(invoke_id & 0xFF);
        buf.insert(buf.end(), payload.begin(), payload.end());
        return buf;
    }
};

inline void write_u16(std::vector<uint8_t>& buf, uint16_t v) {
    buf.push_back((v >> 8) & 0xFF);
    buf.push_back(v & 0xFF);
}

inline void write_u32(std::vector<uint8_t>& buf, uint32_t v) {
    buf.push_back((v >> 24) & 0xFF);
    buf.push_back((v >> 16) & 0xFF);
    buf.push_back((v >> 8) & 0xFF);
    buf.push_back(v & 0xFF);
}

inline void write_float(std::vector<uint8_t>& buf, float v) {
    uint32_t bits;
    std::memcpy(&bits, &v, sizeof(v));
    write_u32(buf, bits);
}

constexpr uint32_t PROTOCOL_VERSION = 0x80000000;
constexpr uint32_t NOMENCLATURE_VERSION = 0x40000000;
constexpr uint32_t POLL_EXT_PERIOD_NU_1SEC = 0x80000000;

constexpr uint32_t OBJ_CLASS_MDS = 0x0021;
constexpr uint32_t OBJ_CLASS_NUMERIC = 0x00010006;
constexpr uint32_t EVENT_TYPE_MDS_CREATE = 0x0D06;
constexpr uint16_t ACTION_TYPE_EXTENDED_POLL = 0xF13B;
constexpr uint32_t STATE_VALID = 0x80000000;

constexpr uint32_t PHYSIO_ID_FHR1 = 0x0157;
constexpr uint32_t PHYSIO_ID_TOCO = 0x0160;

struct AssociationRequest {
    uint16_t invoke_id{1};

    std::vector<uint8_t> serialize() const {
        std::vector<uint8_t> payload;
        write_u32(payload, PROTOCOL_VERSION);
        write_u32(payload, NOMENCLATURE_VERSION);
        write_u32(payload, 0x00010001);
        write_u32(payload, POLL_EXT_PERIOD_NU_1SEC);

        ROIVapdu apdu{invoke_id, APDUType::ROIVapdu, payload};
        return apdu.serialize();
    }
};

struct AssociationResponse {
    uint16_t invoke_id{1};

    std::vector<uint8_t> serialize() const {
        std::vector<uint8_t> payload;
        write_u32(payload, PROTOCOL_VERSION);
        write_u32(payload, NOMENCLATURE_VERSION);
        write_u32(payload, 1364);
        ROIVapdu apdu{invoke_id, APDUType::RORSapdu, payload};
        return apdu.serialize();
    }
};

struct MDSCreateEvent {
    uint16_t invoke_id{1};

    std::vector<uint8_t> serialize() const {
        std::vector<uint8_t> payload;
        write_u32(payload, OBJ_CLASS_MDS);
        write_u32(payload, EVENT_TYPE_MDS_CREATE);
        ROIVapdu apdu{invoke_id, APDUType::ROIVapdu, payload};
        return apdu.serialize();
    }
};

struct ExtendedPollDataRequest {
    uint16_t invoke_id{1};

    std::vector<uint8_t> serialize() const {
        std::vector<uint8_t> payload;
        write_u16(payload, 1);
        write_u16(payload, 0);
        write_u16(payload, 0);
        write_u32(payload, ACTION_TYPE_EXTENDED_POLL);

        ROIVapdu apdu{invoke_id, APDUType::ROIVapdu, payload};
        return apdu.serialize();
    }
};

struct ExtendedPollDataResponse {
    uint16_t invoke_id{1};

    std::vector<uint8_t> serialize_numeric(uint16_t handle,
                                           uint32_t physio_id,
                                           float value,
                                           uint32_t rel_time_ms) const 
    {
        std::vector<uint8_t> obs;
        write_u16(obs, handle);
        write_u32(obs, physio_id);
        write_u32(obs, STATE_VALID);
        write_u32(obs, rel_time_ms);
        write_float(obs, value);

        ROIVapdu apdu{invoke_id, APDUType::RORSapdu, obs};
        return apdu.serialize();
    }
};


#endif
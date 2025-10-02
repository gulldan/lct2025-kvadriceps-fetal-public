cmake_minimum_required(VERSION 3.10)
project(module1)

set(CMAKE_CXX_STANDARD 17)

# When building inside Docker we provide LCT_EMBED_PROTO_ROOT to point to the copied proto bundle.
# For local builds fall back to the repo layout where proto/ sits one level up from module1.
if(DEFINED ENV{LCT_EMBED_PROTO_ROOT})
    set(PROTO_DIR $ENV{LCT_EMBED_PROTO_ROOT})
else()
    set(PROTO_DIR ${CMAKE_CURRENT_SOURCE_DIR}/../proto)
endif()

set(PROTO_GEN_DIR ${CMAKE_CURRENT_BINARY_DIR}/proto_generated)
file(MAKE_DIRECTORY ${PROTO_GEN_DIR})

find_package(Protobuf REQUIRED)
find_package(gRPC REQUIRED)

find_program(GRPC_CPP_PLUGIN grpc_cpp_plugin)
if(NOT GRPC_CPP_PLUGIN)
    message(FATAL_ERROR "grpc_cpp_plugin not found! Install libgrpc++-dev and protobuf-compiler-grpc")
endif()

set(PROTO_FILES
    ${PROTO_DIR}/config.proto
    ${PROTO_DIR}/fetal.proto
)

set(PROTO_INCLUDE_DIRS ${PROTO_DIR} ${Protobuf_INCLUDE_DIRS})
set(PROTOC_INCLUDE_ARGS)
foreach(dir IN LISTS PROTO_INCLUDE_DIRS)
    list(APPEND PROTOC_INCLUDE_ARGS --proto_path=${dir})
endforeach()

set(GENERATED_PROTO_SRCS
    ${PROTO_GEN_DIR}/config.pb.cc
    ${PROTO_GEN_DIR}/fetal.pb.cc
    ${PROTO_GEN_DIR}/fetal.grpc.pb.cc
)

set(GENERATED_PROTO_HDRS
    ${PROTO_GEN_DIR}/config.pb.h
    ${PROTO_GEN_DIR}/fetal.pb.h
    ${PROTO_GEN_DIR}/fetal.grpc.pb.h
)

add_custom_command(
    OUTPUT ${GENERATED_PROTO_SRCS} ${GENERATED_PROTO_HDRS}
    COMMAND ${Protobuf_PROTOC_EXECUTABLE}
        ${PROTOC_INCLUDE_ARGS}
        --cpp_out=${PROTO_GEN_DIR}
        --grpc_out=${PROTO_GEN_DIR}
        --plugin=protoc-gen-grpc=${GRPC_CPP_PLUGIN}
        ${PROTO_FILES}
    DEPENDS ${PROTO_FILES}
)

add_custom_target(proto_gen_module1 DEPENDS ${GENERATED_PROTO_SRCS} ${GENERATED_PROTO_HDRS})

add_executable(module1
    src/main.cpp
    src/serial_reader.cpp
    src/parser.cpp
    src/grpc_client.cpp
    src/config_manager.cpp
    ${GENERATED_PROTO_SRCS}
)
# Ensure proto generation runs before building the executable during standalone builds
add_dependencies(module1 proto_gen_module1)

target_include_directories(module1 PRIVATE
    src
    include
    ${PROTO_GEN_DIR}
)
target_link_libraries(module1 PRIVATE gRPC::grpc++ protobuf::libprotobuf)


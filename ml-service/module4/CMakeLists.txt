cmake_minimum_required(VERSION 3.19)
project(ctgsvc LANGUAGES CXX)

option(MODULE4_BUILD_RUNNER "Build standalone CLI runner" ON)
option(MODULE4_BUILD_SERVER "Build streaming gRPC server" ON)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
add_compile_options(-O3 -ffast-math -fopenmp)

file(GLOB SRC_FILES "ctg/src/*.cpp")
list(REMOVE_ITEM SRC_FILES
    "${CMAKE_CURRENT_SOURCE_DIR}/ctg/src/runner.cpp"
)

add_library(ctg_lib STATIC ${SRC_FILES})
set_target_properties(ctg_lib PROPERTIES POSITION_INDEPENDENT_CODE ON)

target_include_directories(ctg_lib PRIVATE
    ${CMAKE_CURRENT_SOURCE_DIR}/ctg/include
    ${CMAKE_CURRENT_SOURCE_DIR}/ctg/src
    /app/third_party/DSPFilters/include
)

set(DSPFILTERS_ROOT /app/third_party/DSPFilters/shared/DSPFilters)
if(EXISTS ${DSPFILTERS_ROOT}/source)
    file(GLOB DSPFILTERS_SRC "${DSPFILTERS_ROOT}/source/*.cpp")
    if(DSPFILTERS_SRC)
        add_library(dspfilters_lib STATIC ${DSPFILTERS_SRC})
        target_include_directories(dspfilters_lib PUBLIC ${DSPFILTERS_ROOT}/include)
        target_link_libraries(ctg_lib PRIVATE dspfilters_lib)
        set_target_properties(dspfilters_lib PROPERTIES POSITION_INDEPENDENT_CODE ON)
    endif()
endif()

find_package(Eigen3 REQUIRED)
find_package(Threads REQUIRED)
find_package(OpenMP)

target_link_libraries(ctg_lib PUBLIC Eigen3::Eigen Threads::Threads)
if(OpenMP_CXX_FOUND)
    target_link_libraries(ctg_lib PRIVATE OpenMP::OpenMP_CXX)
endif()

find_library(MATIO_LIB matio)
if(MATIO_LIB)
    target_link_libraries(ctg_lib PRIVATE ${MATIO_LIB})
endif()

if(MODULE4_BUILD_RUNNER)
    add_executable(ctg_runner ctg/src/runner.cpp)
    target_link_libraries(ctg_runner PRIVATE ctg_lib)
    target_include_directories(ctg_runner PRIVATE
        ${CMAKE_CURRENT_SOURCE_DIR}/ctg/include
        ${CMAKE_CURRENT_SOURCE_DIR}/ctg/src
    )
endif()

if(MODULE4_BUILD_SERVER)
    find_package(Protobuf REQUIRED)
    find_package(gRPC REQUIRED)

    set(DEFAULT_PROTO_DIR ${CMAKE_CURRENT_SOURCE_DIR}/../../embed/proto)
    if(DEFINED MODULE4_PROTO_DIR AND MODULE4_PROTO_DIR)
        set(PROTO_DIR ${MODULE4_PROTO_DIR})
    elseif(EXISTS ${DEFAULT_PROTO_DIR})
        set(PROTO_DIR ${DEFAULT_PROTO_DIR})
    else()
        message(FATAL_ERROR "Unable to locate proto directory for module4")
    endif()

    set(PROTO_GEN_DIR ${CMAKE_CURRENT_BINARY_DIR}/proto_generated)
    file(MAKE_DIRECTORY ${PROTO_GEN_DIR})

    find_program(GRPC_CPP_PLUGIN grpc_cpp_plugin)
    if(NOT GRPC_CPP_PLUGIN)
        message(FATAL_ERROR "grpc_cpp_plugin not found! Install libgrpc++-dev and protobuf-compiler-grpc")
    endif()

    set(PROTO_FILES
        ${PROTO_DIR}/fetal.proto
    )

    set(PROTOC_INCLUDE_ARGS)
    list(APPEND PROTOC_INCLUDE_ARGS --proto_path=${PROTO_DIR})

    set(GENERATED_PROTO_SRCS
        ${PROTO_GEN_DIR}/fetal.pb.cc
        ${PROTO_GEN_DIR}/fetal.grpc.pb.cc
    )
    set(GENERATED_PROTO_HDRS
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

    add_custom_target(proto_gen_module4 DEPENDS ${GENERATED_PROTO_SRCS} ${GENERATED_PROTO_HDRS})

    add_executable(module4_server
        src/server_main.cpp
        src/grpc_server.cpp
        ${GENERATED_PROTO_SRCS}
    )

    add_dependencies(module4_server proto_gen_module4)

    target_include_directories(module4_server
        PRIVATE
            ${CMAKE_CURRENT_SOURCE_DIR}/ctg/include
            ${PROTO_GEN_DIR}
    )

    target_link_libraries(module4_server
        PRIVATE
            ctg_lib
            gRPC::grpc++
            protobuf::libprotobuf
    )

    target_compile_options(module4_server PRIVATE -Wall -Wextra -Wpedantic)
endif()

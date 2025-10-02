cmake_minimum_required(VERSION 3.16)

project(module5 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

option(MODULE5_WARNINGS "Enable extra compiler warnings" ON)
option(MODULE5_BUILD_CLI "Build command-line inference binary" ON)
option(MODULE5_BUILD_SERVER "Build gRPC streaming server" ON)

if(NOT MODULE5_BUILD_CLI AND NOT MODULE5_BUILD_SERVER)
    message(FATAL_ERROR "At least one of MODULE5_BUILD_CLI or MODULE5_BUILD_SERVER must be ON")
endif()

set(ONNXRUNTIME_ROOT "" CACHE PATH "Root directory of the ONNX Runtime installation")

if(NOT ONNXRUNTIME_ROOT AND DEFINED ENV{ONNXRUNTIME_ROOT})
    set(ONNXRUNTIME_ROOT "$ENV{ONNXRUNTIME_ROOT}")
endif()

set(ONNXRUNTIME_INCLUDE_DIR "" CACHE PATH "Path to ONNX Runtime headers")
set(ONNXRUNTIME_LIB_DIR "" CACHE PATH "Path to ONNX Runtime libraries")

if(ONNXRUNTIME_ROOT)
    if(NOT ONNXRUNTIME_INCLUDE_DIR)
        set(ONNXRUNTIME_INCLUDE_DIR "${ONNXRUNTIME_ROOT}/include")
    endif()
    if(NOT ONNXRUNTIME_LIB_DIR)
        set(ONNXRUNTIME_LIB_DIR "${ONNXRUNTIME_ROOT}/lib")
    endif()
endif()

find_path(ONNXRUNTIME_INCLUDE_DIR_FOUND onnxruntime_cxx_api.h
    HINTS ${ONNXRUNTIME_INCLUDE_DIR}
    PATHS ${ONNXRUNTIME_ROOT}
    PATH_SUFFIXES include
)

find_library(ONNXRUNTIME_LIB
    NAMES onnxruntime
    HINTS ${ONNXRUNTIME_LIB_DIR}
    PATHS ${ONNXRUNTIME_ROOT}
    PATH_SUFFIXES lib
)

get_filename_component(ONNXRUNTIME_LIB_DIR_FOUND "${ONNXRUNTIME_LIB}" DIRECTORY)

if(NOT ONNXRUNTIME_INCLUDE_DIR_FOUND OR NOT ONNXRUNTIME_LIB)
    message(FATAL_ERROR "Failed to locate ONNX Runtime. Set ONNXRUNTIME_ROOT or provide ONNXRUNTIME_INCLUDE_DIR/ONNXRUNTIME_LIB_DIR.")
endif()

find_package(nlohmann_json 3.2.0 REQUIRED)

set(MODULE5_FALLBACK_PROTO_DIR ${CMAKE_CURRENT_SOURCE_DIR}/proto)

add_library(patternnet_core STATIC src/patternnet.cpp)

target_include_directories(patternnet_core
    PUBLIC
        ${CMAKE_CURRENT_SOURCE_DIR}/src
        ${ONNXRUNTIME_INCLUDE_DIR_FOUND}
)

target_link_libraries(patternnet_core
    PUBLIC
        nlohmann_json::nlohmann_json
)

if(MODULE5_WARNINGS)
    target_compile_options(patternnet_core PRIVATE -Wall -Wextra -Wpedantic)
endif()

set(MODULE5_INSTALL_TARGETS)

if(MODULE5_BUILD_CLI)
    add_executable(infer src/inference_cli.cpp)
    target_link_libraries(infer PRIVATE patternnet_core ${ONNXRUNTIME_LIB})
    target_link_directories(infer PRIVATE ${ONNXRUNTIME_LIB_DIR_FOUND})
    if(MODULE5_WARNINGS)
        target_compile_options(infer PRIVATE -Wall -Wextra -Wpedantic)
    endif()
    if(UNIX AND NOT APPLE)
        set_target_properties(infer PROPERTIES
            BUILD_RPATH "${ONNXRUNTIME_LIB_DIR_FOUND}"
            INSTALL_RPATH "${ONNXRUNTIME_LIB_DIR_FOUND}"
        )
    endif()
    list(APPEND MODULE5_INSTALL_TARGETS infer)
endif()

if(MODULE5_BUILD_SERVER)
    find_package(Protobuf REQUIRED)
    find_package(gRPC REQUIRED)

    set(DEFAULT_PROTO_DIR ${CMAKE_CURRENT_SOURCE_DIR}/../../embed/proto)
    if(DEFINED MODULE5_PROTO_DIR AND MODULE5_PROTO_DIR)
        set(PROTO_DIR ${MODULE5_PROTO_DIR})
    elseif(EXISTS ${DEFAULT_PROTO_DIR})
        set(PROTO_DIR ${DEFAULT_PROTO_DIR})
    else()
        set(PROTO_DIR ${MODULE5_FALLBACK_PROTO_DIR})
    endif()
    message(STATUS "Module5 proto source: ${PROTO_DIR}")

    set(PROTO_GEN_DIR ${CMAKE_CURRENT_BINARY_DIR}/proto_generated)
    file(MAKE_DIRECTORY ${PROTO_GEN_DIR})

    find_program(GRPC_CPP_PLUGIN grpc_cpp_plugin)
    if(NOT GRPC_CPP_PLUGIN)
        message(FATAL_ERROR "grpc_cpp_plugin not found! Install libgrpc++-dev and protobuf-compiler-grpc")
    endif()

    set(PROTO_FILES
        ${PROTO_DIR}/fetal.proto
    )

    set(PROTO_INCLUDE_DIRS ${PROTO_DIR} ${Protobuf_INCLUDE_DIRS})
    set(PROTOC_INCLUDE_ARGS)
    foreach(dir IN LISTS PROTO_INCLUDE_DIRS)
        list(APPEND PROTOC_INCLUDE_ARGS --proto_path=${dir})
    endforeach()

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

    add_custom_target(proto_gen_module5 DEPENDS ${GENERATED_PROTO_SRCS} ${GENERATED_PROTO_HDRS})

    add_executable(module5_server
        src/server_main.cpp
        src/grpc_server.cpp
        src/catboost_runner.cpp
        ${GENERATED_PROTO_SRCS}
    )
    add_dependencies(module5_server proto_gen_module5)

    target_include_directories(module5_server
        PRIVATE
            ${CMAKE_CURRENT_SOURCE_DIR}/src
            ${PROTO_GEN_DIR}
    )

    target_link_libraries(module5_server
        PRIVATE
            patternnet_core
            ${ONNXRUNTIME_LIB}
            gRPC::grpc++
            protobuf::libprotobuf
    )

    target_link_directories(module5_server PRIVATE ${ONNXRUNTIME_LIB_DIR_FOUND})

    if(MODULE5_WARNINGS)
        target_compile_options(module5_server PRIVATE -Wall -Wextra -Wpedantic)
    endif()

    if(UNIX AND NOT APPLE)
        set_target_properties(module5_server PROPERTIES
            BUILD_RPATH "${ONNXRUNTIME_LIB_DIR_FOUND}"
            INSTALL_RPATH "${ONNXRUNTIME_LIB_DIR_FOUND}"
        )
    endif()

    list(APPEND MODULE5_INSTALL_TARGETS module5_server)
endif()

if(MODULE5_INSTALL_TARGETS)
    install(TARGETS ${MODULE5_INSTALL_TARGETS} RUNTIME DESTINATION bin)
endif()

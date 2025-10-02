cmake_minimum_required(VERSION 3.10)
project(module2)

set(CMAKE_CXX_STANDARD 17)

add_executable(module2 src/emulator.cpp)

find_package(Threads REQUIRED)
target_link_libraries(module2 PRIVATE Threads::Threads)

set(WFDB_INCLUDE_DIR /usr/local/include)
set(WFDB_LIB_DIR /usr/local/lib)
set(WFDB_LIB ${WFDB_LIB_DIR}/libwfdb.so)

if(EXISTS ${WFDB_LIB} AND EXISTS ${WFDB_INCLUDE_DIR})
    target_include_directories(module2 PRIVATE include ${WFDB_INCLUDE_DIR})
    target_link_libraries(module2 PRIVATE ${WFDB_LIB})
    message(STATUS "WFDB found: ${WFDB_LIB}")
else()
    message(FATAL_ERROR "WFDB library or include path not found")
endif()

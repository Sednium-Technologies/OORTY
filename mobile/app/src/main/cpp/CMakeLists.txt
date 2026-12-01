cmake_minimum_required(VERSION 3.22.1)

project("oorty_engine" LANGUAGES C CXX)

set(CMAKE_C_FLAGS "${CMAKE_C_FLAGS} -O3 -fPIC")
set(CMAKE_CXX_FLAGS "${CMAKE_CXX_FLAGS} -O3 -fPIC -std=c++17")

# Target ARMv8.2-A with Dot-Product and FP16 vector extensions
if(${ANDROID_ABI} STREQUAL "arm64-v8a")
    set(CMAKE_C_FLAGS "${CMAKE_C_FLAGS} -march=armv8.2-a+fp16+dotprod")
    set(CMAKE_CXX_FLAGS "${CMAKE_CXX_FLAGS} -march=armv8.2-a+fp16+dotprod")
endif()

# Enable Vulkan, disable unnecessary CPU backends
set(GGML_VULKAN ON CACHE BOOL "Enable Vulkan backend" FORCE)
set(GGML_OPENMP OFF CACHE BOOL "Disable OpenMP to avoid thread contention" FORCE)
set(BUILD_SHARED_LIBS ON CACHE BOOL "Build shared libraries" FORCE)

add_library(oorty_engine SHARED oorty_engine.cpp oorty_pty.cpp)

# Link against Android NDK Vulkan loader and Android log
find_library(vulkan-lib vulkan)
find_library(log-lib log)

if(vulkan-lib)
    target_link_libraries(oorty_engine PRIVATE ${vulkan-lib} ${log-lib})
else()
    target_link_libraries(oorty_engine PRIVATE ${log-lib})
endif()

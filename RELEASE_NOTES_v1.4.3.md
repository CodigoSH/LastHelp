**Built with Go 1.27.5**

### Security
- Built with Go 1.27.5, which fixes GO-2026-7052 in the Go standard library: excessive CPU use in `ReverseProxy` when a backend sends a very large number of trailers. The binaries and the container image are built with it.

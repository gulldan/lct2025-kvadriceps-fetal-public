FROM golang:1.25.1-alpine3.22 AS build

RUN apk add gcc g++ make
WORKDIR /src

COPY . .

ENV CGO_ENABLED=1
RUN go build -o /go/bin/backend

FROM alpine:3.22

COPY --from=build /go/bin/backend /usr/local/bin/backend

CMD ["/usr/local/bin/backend"]
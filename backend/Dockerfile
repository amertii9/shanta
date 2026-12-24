FROM golang:alpine AS builder

ENV GOTOOLCHAIN=auto \
    CGO_ENABLED=0 \
    GOOS=linux

WORKDIR /app

COPY go.mod go.sum ./
RUN go mod download

COPY . .
RUN go build -trimpath -ldflags="-s -w" -o /app/server ./cmd/server

FROM alpine:3.21

RUN apk add --no-cache ca-certificates tzdata && \
    adduser -D -u 10001 appuser

WORKDIR /app

COPY --from=builder /app/server /app/server
RUN mkdir -p /app/uploads /app/backups && chown -R appuser:appuser /app

USER appuser

ENV PORT=8080 \
    UPLOAD_DIR=/app/uploads \
    BACKUP_DIR=/app/backups

EXPOSE 8080

CMD ["/app/server"]

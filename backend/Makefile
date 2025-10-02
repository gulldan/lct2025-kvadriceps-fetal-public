PROTOC_VERSION = 24.3
PROTOC_RELEASES = https://github.com/protocolbuffers/protobuf/releases
SWAGGER_VERSION = 0.30.5
SWAGGER_RELEASES = https://github.com/go-swagger/go-swagger/releases

GO_TOOLCHAIN ?= go1.25.1
GO ?= env GOTOOLCHAIN=$(GO_TOOLCHAIN) go

TOOLS_BIN_DIR = ${PWD}/tools/bin
PROTO_DIR = ${PWD}/proto
PROTO_DIR_BACKEND = $(PROTO_DIR)/back/v1

install-protoc:
	@if [ ! -f $(TOOLS_BIN_DIR)/protoc ]; then \
		cd tools && \
		curl -LO $(PROTOC_RELEASES)/download/v$(PROTOC_VERSION)/protoc-$(PROTOC_VERSION)-linux-x86_64.zip && \
		unzip protoc-$(PROTOC_VERSION)-linux-x86_64.zip -d $(TOOLS_BIN_DIR) && \
		mv $(TOOLS_BIN_DIR)/bin/protoc $(TOOLS_BIN_DIR) && \
		rm -rf $(TOOLS_BIN_DIR)/bin $(TOOLS_BIN_DIR)/readme.txt && \
		rm protoc-$(PROTOC_VERSION)-linux-x86_64.zip; \
	fi

install-go-tools:
	@cd tools && \
	GOBIN=$(TOOLS_BIN_DIR) $(GO) install \
		google.golang.org/protobuf/cmd/protoc-gen-go \
		google.golang.org/grpc/cmd/protoc-gen-go-grpc \
		go.uber.org/mock/mockgen \
		github.com/bufbuild/buf/cmd/protoc-gen-buf-lint \
		github.com/envoyproxy/protoc-gen-validate \
		github.com/daixiang0/gci


install-tools: install-protoc install-go-tools

clear-proto:
	rm -rf \
		$(PROTO_DIR_BACKEND)/*pb.gw.go \
		$(PROTO_DIR_BACKEND)/*.pb.go \

generate-proto: install-tools clear-proto
	$(TOOLS_BIN_DIR)/protoc -I . \
		--plugin=protoc-gen-go=$(TOOLS_BIN_DIR)/protoc-gen-go \
		--plugin=protoc-gen-go-grpc=$(TOOLS_BIN_DIR)/protoc-gen-go-grpc \
		--plugin=protoc-gen-validate=$(TOOLS_BIN_DIR)/protoc-gen-validate \
		-I $(PROTO_DIR) \
		--go_out $(PROTO_DIR) --go_opt paths=source_relative \
		--go-grpc_out $(PROTO_DIR) --go-grpc_opt paths=source_relative \
		--validate_out="lang=go,paths=source_relative:${PROTO_DIR}" \
		--proto_path=$(PROTO_DIR_BACKEND) \
			$(PROTO_DIR_BACKEND)/back.proto

generate: install-tools generate-proto

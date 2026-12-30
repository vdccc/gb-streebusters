PAGES := ../vdccc.github.io

.PHONY: build deploy

build:
	bun run build

deploy: build
	@test -f dist/index.html
	@test -e "$(PAGES)/.git" && test ! -L "$(PAGES)" || { echo "Expected a Pages checkout at $(PAGES)" >&2; exit 1; }
	find "$(PAGES)" -mindepth 1 -maxdepth 1 ! -name .git ! -name .jj ! -name .nojekyll -exec rm -rf -- {} +
	cp -R dist/. "$(PAGES)/"

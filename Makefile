.PHONY: run generate experiments solve clean

NODE ?= node
INSTANCE ?= datasets/city_n10.json

run:
	$(NODE) run.js --all

generate:
	$(NODE) common/generator.js

experiments:
	$(NODE) experiments/run_experiments.js

solve:
	$(NODE) run.js $(INSTANCE)

clean:
	rm -rf results/*.json results/*.csv results/*.svg results/*.png

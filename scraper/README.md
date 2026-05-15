# Scraper

This folder contains the one-time scraper used to generate `tips.json` from Plonk It.

## Setup

Install the Python dependency:

```bash
pip install -r scraper/requirements.txt
```

## Run

Generate the tip file from the live guide pages:

```bash
python scraper/scrape.py --output ../tips.json
```

You can limit the number of pages while testing:

```bash
python scraper/scrape.py --limit 3 --output ../tips.json
```

The scraper reads the guide index, discovers country pages, and extracts clue text, categories, images, and source URLs into a static JSON file.

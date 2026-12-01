# Atmos — Real-Time Weather

A polished, responsive weather dashboard powered by OpenWeatherMap data.

## Features
- Live current conditions and 5-day forecast
- Hourly forecast and precipitation probability
- City search with location suggestions
- Browser geolocation with automatic fallback
- Air quality and pollutant measurements
- Celsius/Fahrenheit switching
- Saved favorite locations
- Country-aware live briefing for weather, local headlines, stocks, and gold
- Regional headline coverage counts and publisher-supplied article photos
- Animated, private Atmos Weather Guide with explainable local recommendations
- Responsive, accessible dashboard design

The briefing supports India, the United States, the United Kingdom, Canada,
Australia, Japan, Singapore, the United Arab Emirates, Germany, and France.
Headlines are linked to their publishers. Photos are displayed only when a feed
provides a secure image URL; missing publisher images are not replaced with
unrelated stock photography. Regional counts summarize fetched headlines and
are not Google Trends search-volume data or live market quotes.

Live headline freshness depends on public news feeds and the browser-side RSS
bridge. A GitHub Actions workflow refreshes a regional offline briefing every
six hours so recent stories remain available if a live feed is temporarily down.
The refresh resolves Google News links to their publisher articles and uses
publisher Open Graph images when available. Generic Google News logos and
reused image URLs are discarded; stories without a verified photo show a
clear placeholder instead.

## Atmos Weather Guide

The animated Weather Guide runs locally in the browser. It needs no AI provider,
AI key, account, or chat subscription, and questions are not sent to a chatbot
service. Its practical suggestions use the current conditions, forecast, and
air-quality data already loaded by Atmos. It can explain rain chances, clothing,
outdoor planning, wind, air quality, visibility, humidity, pressure, sunrise,
and sunset. Use the Live briefing section for news links.

The guide is rule-based, not generative AI, and its suggestions are not official
emergency alerts or medical advice. Weather and briefing data still come from
their existing providers and are subject to those providers' availability,
quotas, and account terms.

## Live demo
https://varnitasthana.github.io/Atmos-The-Real-Time-Weather-App/

## Stack
- HTML5
- Modern CSS
- Vanilla JavaScript
- OpenWeatherMap APIs
- GitHub Pages

## Privacy
Browser geolocation is requested only after the page loads. Precise coordinates
are used for weather requests. Weather Guide questions are processed in the
browser and are not sent to an AI service or saved by the app.


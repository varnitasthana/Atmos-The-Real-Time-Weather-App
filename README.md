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

## Live demo
https://varnitasthana.github.io/Atmos-The-Real-Time-Weather-App/

## Stack
- HTML5
- Modern CSS
- Vanilla JavaScript
- OpenWeatherMap APIs
- GitHub Pages

## Privacy
Browser geolocation is requested only after the page loads and the API key is used
for public weather requests. No location history is sent to a custom server.


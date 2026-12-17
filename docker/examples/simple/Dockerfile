# Start from the official compiled container
FROM ghcr.io/pewu/topola-studio:latest

# Copy the GEDCOM file directly into the public folder
COPY --chown=nonroot:nonroot family.ged /app/public/family.ged

# Configure server to pre-load this GEDCOM file in single-tree mode
ENV STATIC_URL=family.ged

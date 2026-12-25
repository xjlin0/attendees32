ARG PYTHON_VERSION=3.10.12-slim-bookworm
ARG NODE_VERSION=22-bookworm-slim

# Frontend build stage
FROM node:${NODE_VERSION} AS frontend-build-stage
WORKDIR /app
COPY package*.json ./
COPY libraries ./libraries
RUN npm ci || npm install
COPY vite.config.ts tsconfig*.json* ./
COPY attendees/frontend ./attendees/frontend
RUN npm run build

# define an alias for the specfic python version used in this file.
FROM python:${PYTHON_VERSION} AS python

# Python build stage
FROM python AS python-build-stage
ARG BUILD_ENVIRONMENT=production

# Install apt packages
RUN apt-get update && apt-get install --no-install-recommends -y \
  # dependencies for building Python packages
  build-essential \
  # psycopg2 dependencies
  libpq-dev curl vim wget python3-dateutil git less gdal-bin libpango-1.0-0 libpangoft2-1.0-0

# Requirements are installed here to ensure they will be cached.
COPY ./requirements .

# Create Python Dependency and Sub-Dependency Wheels.
RUN pip wheel --wheel-dir /usr/src/app/wheels  \
  -r ${BUILD_ENVIRONMENT}.txt


# Python 'run' stage
FROM python AS python-run-stage

ARG BUILD_ENVIRONMENT=production
ARG APP_HOME=/app

ENV PYTHONUNBUFFERED 1
ENV PYTHONDONTWRITEBYTECODE 1
ENV BUILD_ENV ${BUILD_ENVIRONMENT}

WORKDIR ${APP_HOME}

RUN addgroup --system django \
    && adduser --system --ingroup django django


# PostgreSQL's own package repository: Debian's client is older than the server, and pg_dump (the admin's database
# backup) refuses a server newer than itself. Keep the client below at the version in compose/*/postgres/Dockerfile.
ADD https://www.postgresql.org/media/keys/ACCC4CF8.asc /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc
RUN chmod 644 /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc \
  && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main" \
  > /etc/apt/sources.list.d/pgdg.list

# Install required system dependencies
RUN apt-get update && apt-get install --no-install-recommends -y \
  # psycopg2 dependencies
  libpq-dev postgresql-client-17 \
  # Translations dependencies
  gettext curl vim wget python3-dateutil git less gdal-bin libpango-1.0-0 libpangoft2-1.0-0 \
  # cleaning up unused files
  && apt-get purge -y fontconfig-config mysql-common \
  && apt-get purge -y --auto-remove -o APT::AutoRemove::RecommendsImportant=false \
  && rm -rf /var/lib/apt/lists/*

# All absolute dir copies ignore workdir instruction. All relative dir copies are wrt to the workdir instruction
# copy python dependency wheels from python-build-stage
COPY --from=python-build-stage /usr/src/app/wheels  /wheels/

# use wheels to install python dependencies
RUN pip install --no-cache-dir --no-index --find-links=/wheels/ /wheels/* \
  && rm -rf /wheels/


COPY --chown=django:django ./compose/production/django/entrypoint /entrypoint
RUN sed -i 's/\r$//g' /entrypoint
RUN chmod +x /entrypoint


COPY --chown=django:django ./compose/production/django/start /start
RUN sed -i 's/\r$//g' /start
RUN chmod +x /start
COPY --chown=django:django ./compose/production/django/celery/worker/start /start-celeryworker
RUN sed -i 's/\r$//g' /start-celeryworker
RUN chmod +x /start-celeryworker


COPY --chown=django:django ./compose/production/django/celery/beat/start /start-celerybeat
RUN sed -i 's/\r$//g' /start-celerybeat
RUN chmod +x /start-celerybeat


COPY ./compose/production/django/celery/flower/start /start-flower
RUN sed -i 's/\r$//g' /start-flower
RUN chmod +x /start-flower


# copy application code to WORKDIR
COPY --chown=django:django . ${APP_HOME}

# copy compiled frontend assets from frontend-build-stage
COPY --from=frontend-build-stage --chown=django:django /app/attendees/static/js/bundles ${APP_HOME}/attendees/static/js/bundles
COPY --from=frontend-build-stage --chown=django:django /app/attendees/static/css/bundles ${APP_HOME}/attendees/static/css/bundles
# app.bundle.css refers to the DevExtreme icon fonts the build writes beside it; take the fonts from the same
# build, so collectstatic never meets a stylesheet whose fonts are missing or from another DevExtreme version
COPY --from=frontend-build-stage --chown=django:django /app/attendees/static/fonts ${APP_HOME}/attendees/static/fonts

# make django owner of the WORKDIR directory as well and allow runtime users to write staticfiles
RUN mkdir -p ${APP_HOME}/staticfiles \
    && chown -R django:django ${APP_HOME} \
    && chmod -R 777 ${APP_HOME}/staticfiles

# allow git to read the mounted repo owned by a different uid, so the home page can show the commit sha
RUN git config --system --add safe.directory /app

USER django

ENTRYPOINT ["/entrypoint"]

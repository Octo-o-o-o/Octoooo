FROM node:22-bookworm
LABEL io.octoooo.project="Octoooo" io.octoooo.component="linux-display-tests" io.octoooo.purpose="dev-test" io.octoooo.retention="keep" io.octoooo.commit="unknown" io.octoooo.created-at="unknown"
RUN apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends qtbase5-dev libqt5websockets5-dev libqt5svg5-dev libasound2-dev cmake fonts-wqy-microhei && rm -rf /var/lib/apt/lists/*
ENV ANYVIA_ISOLATED_NATIVE_TEST=1
WORKDIR /repo
CMD ["sh", "surfaces/linux/display/tests/run-isolated.sh"]

version: 2.1
jobs:
  publish:
    docker:
      - image: cimg/node:22.11
        auth:
          username: $DOCKER_USER
          password: $DOCKER_PASSWORD
    steps:
      - checkout
      - run: docker login --username ci --password <<secret:password:high>> registry.shop.io
      - run: curl -H "PRIVATE-TOKEN: <<secret:alnum32:medium>>" https://git.shop.io/api/v4/projects

variables:
  SONAR_TOKEN: "<<secret:hex32:medium>>"
  DOCKER_DRIVER: overlay2
build:
  script:
    - echo "$CI_JOB_TOKEN" | docker login -u gitlab-ci-token --password-stdin $CI_REGISTRY
    - docker build -t $CI_REGISTRY_IMAGE:$CI_COMMIT_SHA .

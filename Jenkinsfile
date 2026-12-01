pipeline {
  agent any

  options {
    timestamps()
    disableConcurrentBuilds()
    timeout(time: 20, unit: 'MINUTES')
  }

  environment {
    IMAGE_NAME = 'fridge-companion'
    CONTAINER_NAME = 'fridge-companion'
    // Published on the host's loopback and on the docker0 gateway only — never
    // on the LAN. The `lodowka` Tailscale container on construct proxies
    // https://lodowka.tail3c95fb.ts.net to 172.17.0.1:3000; Prometheus'
    // blackbox probe uses the same address.
    HOST_PORT = '127.0.0.1:3000'
    BRIDGE_PORT = '172.17.0.1:3000'
    // SQLite database + product photos (host path, bind-mounted to /data).
    DATA_DIR = '/home/schoji/docker/fridge-companion/data'
  }

  stages {
    stage('Checkout') {
      steps {
        checkout scm
      }
    }

    stage('Check docker') {
      steps {
        sh '''
          if ! command -v docker >/dev/null 2>&1; then
            echo "Docker CLI is not available to Jenkins."
            echo "Install Docker CLI on the Jenkins agent, or run Jenkins with Docker socket access."
            exit 127
          fi

          docker version
          docker info >/dev/null
        '''
      }
    }

    stage('Build image') {
      steps {
        sh '''
          docker build \
            -t "$IMAGE_NAME:$BUILD_NUMBER" \
            -t "$IMAGE_NAME:latest" \
            .
        '''
      }
    }

    stage('Deploy') {
      steps {
        // Server-only secrets are injected at RUNTIME (docker run), never baked
        // into the image. Passing `-e VAR` without a value forwards it from the
        // (credential-masked) shell env, so the value never lands on the
        // command line or in `docker inspect` history.
        withCredentials([
          string(credentialsId: 'hermes-api-token', variable: 'HERMES_API_TOKEN'),
          // Key for Hermes' /v1 API (API_SERVER_KEY in the hermes VM's ~/.hermes/.env),
          // used by /api/recognize to read product photos.
          string(credentialsId: 'hermes-v1-key', variable: 'HERMES_V1_KEY'),
        ]) {
          // Replace the running container with the freshly built image.
          sh '''
            # The app runs as uid 1001 and must own the data dir.
            docker run --rm --user 0 --entrypoint chown \
              -v "$DATA_DIR":/data "$IMAGE_NAME:latest" -R 1001:1001 /data

            docker rm -f "$CONTAINER_NAME" 2>/dev/null || true
            docker run -d \
              --name "$CONTAINER_NAME" \
              --restart unless-stopped \
              -p "$HOST_PORT":3000 \
              -p "$BRIDGE_PORT":3000 \
              -v "$DATA_DIR":/data \
              -e HERMES_API_TOKEN \
              -e HERMES_V1_KEY \
              "$IMAGE_NAME:latest"
          '''
        }
      }
    }

    stage('Health check') {
      steps {
        // The port is bound to the host's loopback, which Jenkins (itself a
        // container) can't reach — check from inside the app container.
        sh '''
          for i in $(seq 1 15); do
            if docker exec "$CONTAINER_NAME" wget -q -O /dev/null http://127.0.0.1:3000/api/products; then
              echo "App is up (/api/products OK)"
              exit 0
            fi
            echo "Waiting for app... ($i)"
            sleep 2
          done
          echo "App did not become healthy in time"
          docker logs --tail 50 "$CONTAINER_NAME" || true
          exit 1
        '''
      }
    }
  }

  post {
    success {
      echo "Deployed $IMAGE_NAME:$BUILD_NUMBER on http://${HOST_PORT}"
    }
    failure {
      script {
        if (fileExists('Jenkinsfile')) {
          sh '''
            if command -v docker >/dev/null 2>&1; then
              docker logs --tail 80 "$CONTAINER_NAME" 2>/dev/null || true
            else
              echo "Skipping container logs because Docker CLI is unavailable."
            fi
          '''
        } else {
          echo 'Skipping container logs because no workspace is available.'
        }
      }
    }
    always {
      script {
        if (fileExists('Jenkinsfile')) {
          // Drop dangling images from previous builds.
          sh '''
            if command -v docker >/dev/null 2>&1; then
              docker image prune -f || true
            else
              echo "Skipping docker cleanup because Docker CLI is unavailable."
            fi
          '''
        } else {
          echo 'Skipping docker cleanup because no workspace is available.'
        }
      }
    }
  }
}

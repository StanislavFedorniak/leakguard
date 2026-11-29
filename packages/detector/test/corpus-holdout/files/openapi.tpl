components:
  securitySchemes:
    apiKey:
      type: apiKey
      name: X-Api-Key
      in: header
  schemas:
    Login:
      properties:
        password: { type: string, format: password, example: hunter2-hunter2 }
        accessToken: { type: string, example: "<<secret:jwt:low>>" }

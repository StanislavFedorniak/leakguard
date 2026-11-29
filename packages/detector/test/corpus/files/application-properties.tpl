spring.datasource.url=jdbc:postgresql://db.internal:5432/shop
spring.datasource.username=app
spring.datasource.password=<<secret:password:critical>>
jwt.secret=${JWT_SECRET}
management.endpoints.web.exposure.include=health

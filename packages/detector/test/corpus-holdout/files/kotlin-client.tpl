package com.shop.net

class ApiClient(private val tokenProvider: TokenProvider, private val apiKeyHeader: String = "X-Shop-Key") {
    suspend fun orders(): List<Order> =
        http.get("/orders") { header("Authorization", "Bearer ${tokenProvider.accessToken()}") }
}

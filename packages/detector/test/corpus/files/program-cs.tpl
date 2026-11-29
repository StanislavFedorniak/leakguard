var builder = WebApplication.CreateBuilder(args);

var conn = "Server=tcp:shop.database.windows.net;Database=shop;User ID=admin;Password=<<secret:password:high>>;";
builder.Services.AddDbContext<ShopContext>(o => o.UseSqlServer(conn));

var signingKey = builder.Configuration["Jwt:SigningKey"];
var app = builder.Build();

app.MapPost("/login", async (LoginRequest request, TokenService tokens) =>
{
    string passwordHash = BCrypt.HashPassword(request.Password);
    var token = await tokens.CreateTokenAsync(request.Email);
    return Results.Ok(new { token });
});

app.Run();

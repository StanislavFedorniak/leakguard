public class AuthTests
{
    private const string Token = "<<secret:github-pat:low>>";

    [Fact]
    public async Task Rejects_short_password()
    {
        var result = await _sut.Register(new RegisterRequest { Email = "a@b.c", Password = "P@ssw0rd123" });
        Assert.Equal("Password.TooWeak", result.ErrorCode);
    }
}

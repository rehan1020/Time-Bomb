resource "aws_acm_certificate" "example" {
  domain_name       = "api.example.com"
  validation_method = "DNS"
}

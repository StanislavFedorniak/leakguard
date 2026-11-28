IMAGE := registry.example.com/shop/api

deploy:
	docker login -u bot -p <<secret:password:high>> registry.example.com
	docker push $(IMAGE)
